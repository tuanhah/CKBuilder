import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { AppDatabase } from "../../apps/backend/src/db.js";
import { EventService } from "../../apps/backend/src/services/eventService.js";
import { TicketOrderService } from "../../apps/backend/src/services/ticketOrderService.js";
import { FiberPaymentService, FiberRpcClient } from "../../packages/fiber/src/index.js";
import { toHexQuantity } from "../../packages/shared/src/index.js";
import { MockFiberPairTransport } from "../helpers/mockFiber.js";

const SAMPLE_WALLET = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgzpexytxe6t2pyzuut4qz07cl4es8hyqq3np2yp";

function createOrderEnv(nowFn: () => number, dbPath = ":memory:") {
  const appDb = new AppDatabase(dbPath);
  appDb.migrate();
  appDb.seedDemoUsers();
  const eventService = new EventService(appDb, nowFn);
  const mockFiber = new MockFiberPairTransport(() => Math.floor(nowFn() / 1000));
  const receiverPayments = new FiberPaymentService(new FiberRpcClient(mockFiber.receiverTransport()), nowFn);
  const payerPayments = new FiberPaymentService(new FiberRpcClient(mockFiber.payerTransport()), nowFn);
  const orderService = new TicketOrderService({
    appDb,
    eventService,
    receiverPayments,
    payerPayments,
    receiverNodeName: "charlie",
    defaultExpirySeconds: 300,
    nowFn,
  });
  return { appDb, eventService, orderService, mockFiber, payerPayments };
}

describe("Unit — Fiber Payment Reliability & Settlement [MOCKED FIBER RPC + SQLite]", () => {
  it("01. Verifies valid settlement and enforces idempotency on duplicate payment requests", async () => {
    const { appDb, eventService, orderService, mockFiber } = createOrderEnv(() => 1_800_000_000_000);
    try {
      const ev = eventService.publishEvent(
        eventService.createEvent({
          name: "CKB Builder Meetup",
          location: "Hanoi",
          startTime: "2027-01-15T10:00:00.000Z",
          endTime: "2027-01-15T12:00:00.000Z",
          priceCkb: "10",
          totalTickets: 5,
        }).id
      );

      const order = await orderService.createTicketOrder({ eventId: ev.id, attendeeWallet: SAMPLE_WALLET });
      assert.equal(order.status, "Pending");

      const first = await orderService.payWithTestnetNode(order.id);
      assert.equal(first.order.status, "Paid");
      assert.equal(first.paymentResult.idempotentReplay, false);
      assert.equal(mockFiber.sendPaymentCalls, 1);

      const second = await orderService.payWithTestnetNode(order.id);
      assert.equal(second.order.status, "Paid");
      assert.equal(second.paymentResult.idempotentReplay, true);
      assert.equal(mockFiber.sendPaymentCalls, 1);
    } finally {
      appDb.close();
    }
  });

  it("02. Rejects invalid invoice and expired invoice before sending payment", async () => {
    let now = 1_800_000_000_000;
    const { appDb, payerPayments, mockFiber, eventService, orderService } = createOrderEnv(() => now);
    try {
      await assert.rejects(() => payerPayments.sendPayment({ invoice: "not-a-fiber-invoice" }), /Invalid Fiber invoice/);

      const ev = eventService.publishEvent(
        eventService.createEvent({
          name: "Expiry Meetup",
          location: "Hanoi",
          startTime: "2027-01-15T10:00:00.000Z",
          endTime: "2027-01-15T12:00:00.000Z",
          priceCkb: "10",
          totalTickets: 5,
        }).id
      );
      const order = await orderService.createTicketOrder({
        eventId: ev.id,
        attendeeWallet: SAMPLE_WALLET,
        expirySeconds: 60,
      });

      now += 120_000;
      await assert.rejects(
        () => payerPayments.sendPayment({ invoice: order.payment!.invoice }),
        /already expired/
      );
      assert.equal(mockFiber.sendPaymentCalls, 0);
    } finally {
      appDb.close();
    }
  });

  it("03. Handles insufficient liquidity as Failed without marking order Paid", async () => {
    const { appDb, eventService, orderService, mockFiber } = createOrderEnv(() => 1_800_000_000_000);
    try {
      mockFiber.simulateInsufficientLiquidity = true;
      const ev = eventService.publishEvent(
        eventService.createEvent({
          name: "Liquidity Test",
          location: "Hanoi",
          startTime: "2027-01-15T10:00:00.000Z",
          endTime: "2027-01-15T12:00:00.000Z",
          priceCkb: "10",
          totalTickets: 5,
        }).id
      );
      const order = await orderService.createTicketOrder({ eventId: ev.id, attendeeWallet: SAMPLE_WALLET });
      const res = await orderService.payWithTestnetNode(order.id);
      assert.equal(res.paymentResult.status, "Failed");
      assert.equal(res.order.status, "Pending");
    } finally {
      appDb.close();
    }
  });

  it("04. Rejects mismatched payment_hash and tampered invoice amount during verification", async () => {
    const { appDb, eventService, orderService, mockFiber } = createOrderEnv(() => 1_800_000_000_000);
    try {
      const ev = eventService.publishEvent(
        eventService.createEvent({
          name: "Mismatch Test",
          location: "Hanoi",
          startTime: "2027-01-15T10:00:00.000Z",
          endTime: "2027-01-15T12:00:00.000Z",
          priceCkb: "10",
          totalTickets: 5,
        }).id
      );
      const order = await orderService.createTicketOrder({ eventId: ev.id, attendeeWallet: SAMPLE_WALLET });

      await assert.rejects(
        () => orderService.verifyOrderSettlement(order.id, "0x" + "ff".repeat(32)),
        /Incorrect payment association/
      );

      mockFiber.invoices.get(order.payment!.paymentHash)!.amountHex = toHexQuantity(1_00000000n);
      await assert.rejects(
        () => orderService.verifyOrderSettlement(order.id),
        /Invoice amount mismatch/
      );
    } finally {
      appDb.close();
    }
  });

  it("05. Marks RPC timeout as Uncertain without resending and reconciles cleanly", async () => {
    const { appDb, eventService, orderService, mockFiber } = createOrderEnv(() => 1_800_000_000_000);
    try {
      mockFiber.simulateTimeoutOnSend = true;
      const ev = eventService.publishEvent(
        eventService.createEvent({
          name: "Timeout Test",
          location: "Hanoi",
          startTime: "2027-01-15T10:00:00.000Z",
          endTime: "2027-01-15T12:00:00.000Z",
          priceCkb: "10",
          totalTickets: 5,
        }).id
      );
      const order = await orderService.createTicketOrder({ eventId: ev.id, attendeeWallet: SAMPLE_WALLET });
      const res = await orderService.payWithTestnetNode(order.id);
      assert.equal(res.paymentResult.status, "Uncertain");
      assert.equal(res.order.payment?.status, "Uncertain");
      assert.equal(mockFiber.sendPaymentCalls, 1);

      const reconciled = await orderService.verifyOrderSettlement(order.id);
      assert.equal(reconciled.status, "Paid");
      assert.equal(mockFiber.sendPaymentCalls, 1);
    } finally {
      appDb.close();
    }
  });

  it("06. Reconciles pending orders after database restart and preserves late settlements", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ckbuilder-w07-pay-"));
    const dbFile = path.join(tmpDir, "test.db");
    let now = 1_800_000_000_000;
    const mockFiber = new MockFiberPairTransport(() => Math.floor(now / 1000));

    try {
      // Run 1: create order, let local reservation expire, then close DB
      const db1 = new AppDatabase(dbFile);
      db1.migrate();
      db1.seedDemoUsers();
      const evSvc1 = new EventService(db1, () => now);
      const ordSvc1 = new TicketOrderService({
        appDb: db1,
        eventService: evSvc1,
        receiverPayments: new FiberPaymentService(new FiberRpcClient(mockFiber.receiverTransport()), () => now),
        payerPayments: new FiberPaymentService(new FiberRpcClient(mockFiber.payerTransport()), () => now),
        receiverNodeName: "charlie",
        nowFn: () => now,
      });
      const ev = evSvc1.publishEvent(
        evSvc1.createEvent({
          name: "Restart Recovery Event",
          location: "Hanoi",
          startTime: "2027-01-15T10:00:00.000Z",
          endTime: "2027-01-15T12:00:00.000Z",
          priceCkb: "10",
          totalTickets: 2,
        }).id
      );
      const ord = await ordSvc1.createTicketOrder({
        eventId: ev.id,
        attendeeWallet: SAMPLE_WALLET,
        expirySeconds: 60,
      });
      now += 120_000;
      evSvc1.releaseExpiredReservations();
      assert.equal(ordSvc1.getOrder(ord.id)!.status, "Expired");
      db1.close();

      // Late payment settles on Fiber while app was restarted
      mockFiber.invoices.get(ord.payment!.paymentHash)!.status = "Paid";

      // Run 2: reopen SQLite and verify late settlement is honored, never discarded
      const db2 = new AppDatabase(dbFile);
      const evSvc2 = new EventService(db2, () => now);
      const ordSvc2 = new TicketOrderService({
        appDb: db2,
        eventService: evSvc2,
        receiverPayments: new FiberPaymentService(new FiberRpcClient(mockFiber.receiverTransport()), () => now),
        payerPayments: new FiberPaymentService(new FiberRpcClient(mockFiber.payerTransport()), () => now),
        receiverNodeName: "charlie",
        nowFn: () => now,
      });
      const verified = await ordSvc2.verifyOrderSettlement(ord.id);
      assert.equal(verified.status, "Paid");
      assert.equal(verified.lateSettlement, true);
      assert.ok(verified.issuanceJob);
      db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
