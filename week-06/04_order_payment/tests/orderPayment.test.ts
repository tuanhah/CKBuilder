import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { FiberPaymentService } from "../../02_payment_service/src/paymentService.js";
import { FiberRpcClient } from "../../shared/fiberRpcClient.js";
import type { FiberRpcTransport, InvoiceStatus } from "../../shared/fiberTypes.js";
import { toHexQuantity } from "../../shared/shannons.js";
import { OrderPaymentService } from "../src/orderPaymentService.js";
import { OrderStore } from "../src/orderStore.js";

/**
 * Exercise 04 — Order & Payment Integration Tests (6 Required Cases)
 * Uses real SQLite (`node:sqlite`) persistence and deterministic mocked Fiber RPC.
 */

interface MockInvoiceEntry {
  invoiceAddress: string;
  paymentHash: string;
  amountHex: string;
  createdSec: number;
  expirySec: number;
  status: InvoiceStatus;
}

class MockMerchantTransport implements FiberRpcTransport {
  readonly invoices = new Map<string, MockInvoiceEntry>();
  private counter = 1;
  private readonly nowSecFn: () => number;

  constructor(nowSecFn: () => number) {
    this.nowSecFn = nowSecFn;
  }

  async call<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
    if (method === "new_invoice") {
      const p = params[0] as { amount: string; expiry?: string };
      const id = this.counter++;
      const paymentHash = `0x${id.toString(16).padStart(64, "0")}`;
      const invoiceAddress = `fibt10000000001pp5order${id}`;
      const expirySec = p.expiry ? Number(BigInt(p.expiry)) : 900;
      const entry: MockInvoiceEntry = {
        invoiceAddress,
        paymentHash,
        amountHex: p.amount,
        createdSec: this.nowSecFn(),
        expirySec,
        status: "Open",
      };
      this.invoices.set(paymentHash, entry);
      return {
        invoice_address: invoiceAddress,
        invoice: {
          currency: "Fibt",
          amount: entry.amountHex,
          payment_hash: paymentHash,
          timestamp: toHexQuantity(entry.createdSec),
          attrs: [{ expiry_time: toHexQuantity(entry.expirySec) }],
        },
      } as T;
    }

    if (method === "get_invoice") {
      const { payment_hash } = params[0] as { payment_hash: string };
      const entry = this.invoices.get(payment_hash);
      if (!entry) throw new Error(`Invoice not found: ${payment_hash}`);
      return {
        invoice_address: entry.invoiceAddress,
        status: entry.status,
        invoice: {
          currency: "Fibt",
          amount: entry.amountHex,
          payment_hash: entry.paymentHash,
          timestamp: toHexQuantity(entry.createdSec),
          attrs: [{ expiry_time: toHexQuantity(entry.expirySec) }],
        },
      } as T;
    }

    throw new Error(`Unexpected RPC method: ${method}`);
  }
}

describe("Exercise 04 — OrderPaymentService [SQLite + MOCKED FIBER RPC]", () => {
  it("01. Successful order creation, verified settlement, and fulfilment", async () => {
    const nowMs = 1_800_000_000_000;
    const transport = new MockMerchantTransport(() => Math.floor(nowMs / 1000));
    const store = new OrderStore(":memory:");
    const payments = new FiberPaymentService(new FiberRpcClient(transport), () => nowMs);
    const svc = new OrderPaymentService(store, payments, () => nowMs);

    const order = await svc.createOrder({ productName: "Event Pass #01", amountCkb: "10" });
    assert.equal(order.paymentStatus, "pending");
    assert.equal(order.fulfilled, false);

    // Simulate verified settlement on merchant Fiber node
    transport.invoices.get(order.paymentHash)!.status = "Paid";

    const paid = await svc.verifyOrderPayment(order.orderId);
    assert.equal(paid.paymentStatus, "paid");
    assert.ok(paid.paidAt !== null);

    const fulfilled = await svc.fulfillOrder(order.orderId);
    assert.equal(fulfilled.fulfilled, true);
    assert.ok(fulfilled.fulfilledAt !== null);
    store.close();
  });

  it("02. Unpaid order remains pending and cannot be fulfilled", async () => {
    const nowMs = 1_800_000_000_000;
    const transport = new MockMerchantTransport(() => Math.floor(nowMs / 1000));
    const store = new OrderStore(":memory:");
    const svc = new OrderPaymentService(
      store,
      new FiberPaymentService(new FiberRpcClient(transport), () => nowMs),
      () => nowMs
    );

    const order = await svc.createOrder({ productName: "VIP Pass", amountCkb: "25" });
    const checked = await svc.verifyOrderPayment(order.orderId);
    assert.equal(checked.paymentStatus, "pending");

    await assert.rejects(() => svc.fulfillOrder(order.orderId), /Cannot fulfill order/);
    store.close();
  });

  it("03. Expired invoice transitions order to expired and blocks fulfilment", async () => {
    let nowMs = 1_800_000_000_000;
    const transport = new MockMerchantTransport(() => Math.floor(nowMs / 1000));
    const store = new OrderStore(":memory:");
    const svc = new OrderPaymentService(
      store,
      new FiberPaymentService(new FiberRpcClient(transport), () => nowMs),
      () => nowMs
    );

    const order = await svc.createOrder({
      productName: "Early Bird Pass",
      amountCkb: "15",
      expirySeconds: 60,
    });

    // Advance clock past expiry
    nowMs += 120_000;
    const checked = await svc.verifyOrderPayment(order.orderId);
    assert.equal(checked.paymentStatus, "expired");

    await assert.rejects(() => svc.fulfillOrder(order.orderId), /payment status is 'expired'/);
    store.close();
  });

  it("04. Incorrect payment association (mismatched payment_hash or amount) is rejected", async () => {
    const nowMs = 1_800_000_000_000;
    const transport = new MockMerchantTransport(() => Math.floor(nowMs / 1000));
    const store = new OrderStore(":memory:");
    const svc = new OrderPaymentService(
      store,
      new FiberPaymentService(new FiberRpcClient(transport), () => nowMs),
      () => nowMs
    );

    const order = await svc.createOrder({ productName: "Standard Pass", amountCkb: "10" });

    // A: Client supplies another order's payment_hash
    await assert.rejects(
      () => svc.verifyOrderPayment(order.orderId, "0x" + "ff".repeat(32)),
      /Incorrect payment association/
    );

    // B: Invoice returned by node has tampered amount
    transport.invoices.get(order.paymentHash)!.amountHex = toHexQuantity(1_00000000n); // 1 CKB instead of 10 CKB
    await assert.rejects(() => svc.verifyOrderPayment(order.orderId), /Invoice amount mismatch/);
    store.close();
  });

  it("05. Duplicate fulfilment is blocked atomically", async () => {
    const nowMs = 1_800_000_000_000;
    const transport = new MockMerchantTransport(() => Math.floor(nowMs / 1000));
    const store = new OrderStore(":memory:");
    const svc = new OrderPaymentService(
      store,
      new FiberPaymentService(new FiberRpcClient(transport), () => nowMs),
      () => nowMs
    );

    const order = await svc.createOrder({ productName: "Workshop Pass", amountCkb: "5" });
    transport.invoices.get(order.paymentHash)!.status = "Paid";

    const first = await svc.fulfillOrder(order.orderId);
    assert.equal(first.fulfilled, true);

    await assert.rejects(() => svc.fulfillOrder(order.orderId), /Duplicate fulfilment blocked/);
    store.close();
  });

  it("06. Reconciliation after application restart recovers pending SQLite orders", async () => {
    const nowMs = 1_800_000_000_000;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ckbuilder-w06-"));
    const dbFile = path.join(tmpDir, "orders.db");
    const transport = new MockMerchantTransport(() => Math.floor(nowMs / 1000));

    try {
      // Process lifecycle #1: create pending order and shut down
      const store1 = new OrderStore(dbFile);
      const svc1 = new OrderPaymentService(
        store1,
        new FiberPaymentService(new FiberRpcClient(transport), () => nowMs),
        () => nowMs
      );
      const created = await svc1.createOrder({ productName: "Conference Ticket", amountCkb: "20" });
      assert.equal(created.paymentStatus, "pending");
      store1.close();

      // Payment settles on Fiber while app is offline
      transport.invoices.get(created.paymentHash)!.status = "Paid";

      // Process lifecycle #2: restart app with fresh SQLite connection and reconcile
      const store2 = new OrderStore(dbFile);
      const svc2 = new OrderPaymentService(
        store2,
        new FiberPaymentService(new FiberRpcClient(transport), () => nowMs),
        () => nowMs
      );
      const recovered = await svc2.reconcilePendingOrders();
      assert.equal(recovered.length, 1);
      assert.equal(recovered[0].orderId, created.orderId);
      assert.equal(recovered[0].paymentStatus, "paid");
      store2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
