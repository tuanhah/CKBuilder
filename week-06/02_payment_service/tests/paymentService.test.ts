import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FiberRpcClient, FiberRpcError } from "../../shared/fiberRpcClient.js";
import type { FiberRpcTransport, PaymentResult } from "../../shared/fiberTypes.js";
import { toHexQuantity } from "../../shared/shannons.js";
import { FiberPaymentService } from "../src/paymentService.js";

/**
 * Exercise 02 — Mocked Reliability & Idempotency Unit Tests (8 Required Cases)
 *
 * Clearly isolated from live Fiber network tests so every failure mode
 * (timeout, RPC outage, duplicate request, expiry, insufficient liquidity)
 * is deterministic and reproducible without risking funds.
 */

type MockHandler = (method: string, params: unknown[]) => Promise<unknown> | unknown;

class MockFiberTransport implements FiberRpcTransport {
  readonly calls: Array<{ method: string; params: unknown[] }> = [];
  private readonly handler: MockHandler;

  constructor(handler: MockHandler) {
    this.handler = handler;
  }

  async call<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
    this.calls.push({ method, params });
    return (await this.handler(method, params)) as T;
  }
}

const NOW_MS = 1_800_000_000_000; // Fixed deterministic clock
const NOW_SEC = Math.floor(NOW_MS / 1000);
const SAMPLE_HASH = "0x" + "ab".repeat(32);
const SAMPLE_INVOICE = "fibt10000000001pp5samplevalidtestinvoice";

function makeParsedInvoice(expirySeconds = 3600, createdSec = NOW_SEC) {
  return {
    invoice: {
      currency: "Fibt",
      amount: toHexQuantity(10_00000000n),
      payment_hash: SAMPLE_HASH,
      timestamp: toHexQuantity(createdSec),
      attrs: [{ expiry_time: toHexQuantity(expirySeconds) }],
    },
  };
}

describe("Exercise 02 — FiberPaymentService [MOCKED RELIABILITY TESTS]", () => {
  it("01. Successful payment (Created -> Success)", async () => {
    let pollCount = 0;
    const transport = new MockFiberTransport((method) => {
      if (method === "parse_invoice") return makeParsedInvoice();
      if (method === "send_payment") {
        return {
          payment_hash: SAMPLE_HASH,
          status: "Created",
          created_at: "0x1",
          last_updated_at: "0x1",
          fee: "0x0",
        } satisfies PaymentResult;
      }
      if (method === "get_payment") {
        pollCount++;
        return {
          payment_hash: SAMPLE_HASH,
          status: pollCount >= 2 ? "Success" : "Inflight",
          created_at: "0x1",
          last_updated_at: "0x2",
          fee: toHexQuantity(1_000_000n), // 0.01 CKB fee
        } satisfies PaymentResult;
      }
      throw new Error(`Unexpected RPC: ${method}`);
    });

    const svc = new FiberPaymentService(new FiberRpcClient(transport), () => NOW_MS);
    const res = await svc.sendPayment({
      invoice: SAMPLE_INVOICE,
      idempotencyKey: "pay-01",
      pollIntervalMs: 5,
    });

    assert.equal(res.status, "Success");
    assert.equal(res.paymentHash, SAMPLE_HASH);
    assert.equal(res.feeCkb, "0.01");
    assert.equal(res.idempotentReplay, false);
  });

  it("02. Invalid invoice is rejected before calling send_payment", async () => {
    const transport = new MockFiberTransport(() => {
      throw new Error("Should not call RPC for malformed prefix");
    });
    const svc = new FiberPaymentService(new FiberRpcClient(transport), () => NOW_MS);

    await assert.rejects(
      () => svc.sendPayment({ invoice: "not-a-fiber-invoice" }),
      /Invalid Fiber invoice format/
    );
    assert.equal(transport.calls.length, 0);
  });

  it("03. Expired invoice is rejected before calling send_payment", async () => {
    const transport = new MockFiberTransport((method) => {
      if (method === "parse_invoice") {
        // Created 2 hours ago with 1 hour expiry -> expired
        return makeParsedInvoice(3600, NOW_SEC - 7200);
      }
      throw new Error(`Should not call ${method} on expired invoice`);
    });

    const svc = new FiberPaymentService(new FiberRpcClient(transport), () => NOW_MS);
    await assert.rejects(() => svc.sendPayment({ invoice: SAMPLE_INVOICE }), /already expired/);
    assert.equal(
      transport.calls.filter((c) => c.method === "send_payment").length,
      0
    );
  });

  it("04. Insufficient liquidity returns Failed status with error reason", async () => {
    const transport = new MockFiberTransport((method) => {
      if (method === "parse_invoice") return makeParsedInvoice();
      if (method === "send_payment") {
        return {
          payment_hash: SAMPLE_HASH,
          status: "Failed",
          created_at: "0x1",
          last_updated_at: "0x1",
          fee: "0x0",
          failed_error: "Failed to build route: insufficient outbound liquidity",
        } satisfies PaymentResult;
      }
      throw new Error(`Unexpected RPC: ${method}`);
    });

    const svc = new FiberPaymentService(new FiberRpcClient(transport), () => NOW_MS);
    const res = await svc.sendPayment({ invoice: SAMPLE_INVOICE });
    assert.equal(res.status, "Failed");
    assert.match(res.failedError ?? "", /insufficient/i);
  });

  it("05. Duplicate payment request uses idempotency key and never calls send_payment twice", async () => {
    const transport = new MockFiberTransport((method) => {
      if (method === "parse_invoice") return makeParsedInvoice();
      if (method === "send_payment" || method === "get_payment") {
        return {
          payment_hash: SAMPLE_HASH,
          status: "Success",
          created_at: "0x1",
          last_updated_at: "0x2",
          fee: "0x0",
        } satisfies PaymentResult;
      }
      throw new Error(`Unexpected RPC: ${method}`);
    });

    const svc = new FiberPaymentService(new FiberRpcClient(transport), () => NOW_MS);
    const first = await svc.sendPayment({ invoice: SAMPLE_INVOICE, idempotencyKey: "order-42" });
    const second = await svc.sendPayment({ invoice: SAMPLE_INVOICE, idempotencyKey: "order-42" });

    assert.equal(first.status, "Success");
    assert.equal(first.idempotentReplay, false);
    assert.equal(second.status, "Success");
    assert.equal(second.idempotentReplay, true);
    assert.equal(
      transport.calls.filter((c) => c.method === "send_payment").length,
      1,
      "send_payment MUST be called only once"
    );
  });

  it("06. RPC connection failure surfaces typed FiberRpcError", async () => {
    const transport = new MockFiberTransport((method) => {
      throw new FiberRpcError({
        message: "connect ECONNREFUSED 127.0.0.1:8227",
        code: "NETWORK_ERROR",
        method,
        isNetworkError: true,
      });
    });

    const svc = new FiberPaymentService(new FiberRpcClient(transport), () => NOW_MS);
    await assert.rejects(
      () => svc.getInvoiceStatus(SAMPLE_HASH),
      (err: unknown) => err instanceof FiberRpcError && err.isNetworkError === true
    );
  });

  it("07. Payment RPC timeout returns Uncertain and NEVER blindly resends", async () => {
    const transport = new MockFiberTransport((method) => {
      if (method === "parse_invoice") return makeParsedInvoice();
      if (method === "send_payment") {
        throw new FiberRpcError({
          message: "Fiber RPC timeout after 5000ms calling send_payment",
          code: "TIMEOUT",
          method,
          isTimeout: true,
        });
      }
      throw new Error(`Unexpected RPC: ${method}`);
    });

    const svc = new FiberPaymentService(new FiberRpcClient(transport), () => NOW_MS);
    const res = await svc.sendPayment({ invoice: SAMPLE_INVOICE, idempotencyKey: "timeout-key" });

    assert.equal(res.status, "Uncertain");
    assert.equal(res.paymentHash, SAMPLE_HASH);
    assert.equal(
      transport.calls.filter((c) => c.method === "send_payment").length,
      1
    );
  });

  it("08. Recovery & status reconciliation resolves Uncertain payment via get_payment", async () => {
    let timedOutOnce = false;
    const transport = new MockFiberTransport((method) => {
      if (method === "parse_invoice") return makeParsedInvoice();
      if (method === "send_payment") {
        if (!timedOutOnce) {
          timedOutOnce = true;
          throw new FiberRpcError({
            message: "Timeout during send_payment",
            code: "TIMEOUT",
            method,
            isTimeout: true,
          });
        }
        throw new Error("BUG: Must not resend after timeout!");
      }
      if (method === "get_payment") {
        return {
          payment_hash: SAMPLE_HASH,
          status: "Success",
          created_at: "0x1",
          last_updated_at: "0x5",
          fee: toHexQuantity(500_000n),
        } satisfies PaymentResult;
      }
      throw new Error(`Unexpected RPC: ${method}`);
    });

    const svc = new FiberPaymentService(new FiberRpcClient(transport), () => NOW_MS);
    const uncertain = await svc.sendPayment({ invoice: SAMPLE_INVOICE, idempotencyKey: "recover-1" });
    assert.equal(uncertain.status, "Uncertain");

    // Reconcile using payment_hash — must NOT call send_payment again
    const reconciled = await svc.reconcilePayment(uncertain.paymentHash);
    assert.equal(reconciled.status, "Success");
    assert.equal(reconciled.feeCkb, "0.005");
    assert.equal(transport.calls.filter((c) => c.method === "send_payment").length, 1);
  });
});
