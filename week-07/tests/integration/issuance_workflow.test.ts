import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { AppDatabase } from "../../apps/backend/src/db.js";
import { EventService } from "../../apps/backend/src/services/eventService.js";
import { IssuanceService } from "../../apps/backend/src/services/issuanceService.js";
import { TicketOrderService } from "../../apps/backend/src/services/ticketOrderService.js";
import {
  TICKET_STATE_BYTES,
  TICKET_STATUS_VALID,
  decodeTicketState,
  encodeTicketState,
} from "../../packages/ckb/src/index.js";
import { FiberPaymentService, FiberRpcClient } from "../../packages/fiber/src/index.js";
import { MockCkbVerifier, MockFiberPairTransport } from "../helpers/mockFiber.js";

const ATTENDEE_WALLET = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgzpexytxe6t2pyzuut4qz07cl4es8hyqq3np2yp";
const OTHER_WALLET = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2qf8jhpykkcjyp42r8g8l7077s3x075s6g8m82h5";

describe("Integration — Digital Ticket Issuance & Molecule Codec [SQLite + Mocked CKB RPC]", () => {
  it("01. Molecule TicketState round-trips to exact 93-byte Week 05 format", () => {
    const encoded = encodeTicketState({
      sporeId: ("0x" + "11".repeat(32)) as `0x${string}`,
      organizerLockHash: ("0x" + "22".repeat(32)) as `0x${string}`,
      eventId: 20261225n,
      status: TICKET_STATUS_VALID,
    });
    const decoded = decodeTicketState(encoded);
    assert.equal((encoded.length - 2) / 2, TICKET_STATE_BYTES);
    assert.equal(decoded.eventId, 20261225n);
    assert.equal(decoded.status, TICKET_STATUS_VALID);
  });

  it("02. Rejects unpaid order, verifies paid issuance, and blocks duplicate issuance", async () => {
    const now = 1_800_000_000_000;
    const appDb = new AppDatabase(":memory:");
    appDb.migrate();
    appDb.seedDemoUsers();

    const mockFiber = new MockFiberPairTransport(() => Math.floor(now / 1000));
    const eventService = new EventService(appDb, () => now);
    const orderService = new TicketOrderService({
      appDb,
      eventService,
      receiverPayments: new FiberPaymentService(new FiberRpcClient(mockFiber.receiverTransport()), () => now),
      payerPayments: new FiberPaymentService(new FiberRpcClient(mockFiber.payerTransport()), () => now),
      receiverNodeName: "charlie",
      nowFn: () => now,
    });
    const verifier = new MockCkbVerifier();
    const issuanceService = new IssuanceService({ appDb, orderService, verifier, nowFn: () => now });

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
      const ord = await orderService.createTicketOrder({ eventId: ev.id, attendeeWallet: ATTENDEE_WALLET });

      // Unpaid order rejected
      assert.throws(() => issuanceService.prepareIssuanceJob(ord.id), /unpaid order/);

      // Pay order, then issue
      await orderService.payWithTestnetNode(ord.id);
      const prep = issuanceService.prepareIssuanceJob(ord.id);
      assert.equal(prep.canSubmitNewTx, true);

      const txHash = "0x" + "a1".repeat(32);
      const sporeId = "0x" + "b1".repeat(32);
      const stateTypeId = "0x" + "c1".repeat(32);

      issuanceService.recordSubmittedIssuance({
        orderId: ord.id,
        issuerWallet: ATTENDEE_WALLET,
        txHash,
        sporeId,
        stateTypeId,
      });

      // Duplicate mint tx with different txHash blocked
      assert.throws(
        () =>
          issuanceService.recordSubmittedIssuance({
            orderId: ord.id,
            issuerWallet: ATTENDEE_WALLET,
            txHash: "0x" + "d1".repeat(32),
            sporeId: "0x" + "e1".repeat(32),
            stateTypeId: "0x" + "f1".repeat(32),
          }),
        /Duplicate issuance blocked/
      );

      const verified = await issuanceService.verifyIssuanceOnChain(ord.id);
      assert.equal(verified.job.status, "Verified");
      assert.equal(verified.ticket.onchainVerified, true);
    } finally {
      appDb.close();
    }
  });

  it("03. Rejects ownership mismatch and recovers pending tx after SQLite restart", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ckbuilder-w07-iss-"));
    const dbFile = path.join(tmpDir, "issuance.db");
    const now = 1_800_000_000_000;
    const mockFiber = new MockFiberPairTransport(() => Math.floor(now / 1000));
    const verifier = new MockCkbVerifier();

    try {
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
      const issSvc1 = new IssuanceService({ appDb: db1, orderService: ordSvc1, verifier, nowFn: () => now });

      const ev = evSvc1.publishEvent(
        evSvc1.createEvent({
          name: "Recovery Event",
          location: "Hanoi",
          startTime: "2027-01-15T10:00:00.000Z",
          endTime: "2027-01-15T12:00:00.000Z",
          priceCkb: "10",
          totalTickets: 5,
        }).id
      );

      // Order A: ownership mismatch rejected
      const ordA = await ordSvc1.createTicketOrder({ eventId: ev.id, attendeeWallet: ATTENDEE_WALLET });
      await ordSvc1.payWithTestnetNode(ordA.id);
      const txMismatch = "0x" + "55".repeat(32);
      verifier.txState.set(txMismatch, {
        txCommitted: true,
        txStatus: "committed",
        sporeLive: true,
        ownerAddress: OTHER_WALLET,
        ownerMatchesExpected: false,
        sporeContentText: "{}",
        sporeOutPoint: { txHash: txMismatch, index: "0x0" },
        stateCellLive: true,
        stateStatus: "Valid",
        stateOutPoint: { txHash: txMismatch, index: "0x1" },
        organizerLockHash: "0x" + "11".repeat(32),
        onchainEventId: "1",
      });
      issSvc1.recordSubmittedIssuance({
        orderId: ordA.id,
        issuerWallet: ATTENDEE_WALLET,
        txHash: txMismatch,
        sporeId: "0x" + "56".repeat(32),
        stateTypeId: "0x" + "57".repeat(32),
      });
      await assert.rejects(() => issSvc1.verifyIssuanceOnChain(ordA.id), /Ownership mismatch/);

      // Order B: pending tx saved before crash, then recovered on restart
      const ordB = await ordSvc1.createTicketOrder({ eventId: ev.id, attendeeWallet: ATTENDEE_WALLET });
      await ordSvc1.payWithTestnetNode(ordB.id);
      const txRecover = "0x" + "66".repeat(32);
      verifier.txState.set(txRecover, {
        txCommitted: false,
        txStatus: "pending",
        sporeLive: false,
        ownerAddress: null,
        ownerMatchesExpected: false,
        sporeContentText: null,
        sporeOutPoint: null,
        stateCellLive: false,
        stateStatus: "No State Cell",
        stateOutPoint: null,
        organizerLockHash: null,
        onchainEventId: null,
      });
      issSvc1.recordSubmittedIssuance({
        orderId: ordB.id,
        issuerWallet: ATTENDEE_WALLET,
        txHash: txRecover,
        sporeId: "0x" + "67".repeat(32),
        stateTypeId: "0x" + "68".repeat(32),
      });
      const stillPending = await issSvc1.verifyIssuanceOnChain(ordB.id);
      assert.equal(stillPending.job.status, "Submitted");
      db1.close();

      // Now tx commits while server restarts
      verifier.txState.delete(txRecover);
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
      const issSvc2 = new IssuanceService({ appDb: db2, orderService: ordSvc2, verifier, nowFn: () => now });
      const recovered = await issSvc2.reconcileSubmittedJobs();
      assert.equal(recovered, 1);
      assert.equal(issSvc2.getTicketByOrder(ordB.id)!.onchainVerified, true);
      db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
