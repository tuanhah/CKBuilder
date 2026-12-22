import { randomBytes } from "node:crypto";
import { FiberRpcClient, FiberRpcError } from "../../shared/fiberRpcClient.js";
import {
  extractInvoiceAttrs,
  extractInvoiceTimestamp,
  extractPaymentHash,
  type GetInvoiceResult,
  type InvoiceData,
  type InvoiceStatus,
  type PaymentResult,
  type PaymentStatus,
} from "../../shared/fiberTypes.js";
import { ckbToShannons, fromHexQuantity, shannonsToCkb, toHexQuantity } from "../../shared/shannons.js";

export interface CreateInvoiceInput {
  amountCkb: string | number | bigint;
  description: string;
  expirySeconds?: number;
  currency?: "Fibb" | "Fibt" | "Fibd";
}

export interface CreatedInvoiceInfo {
  invoiceAddress: string;
  paymentHash: string;
  amountShannons: bigint;
  amountCkb: string;
  expirySeconds: number;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface InvoiceCheckResult {
  paymentHash: string;
  status: InvoiceStatus;
  amountShannons: bigint;
  amountCkb: string;
  isExpired: boolean;
  expiresAtMs: number;
  raw: GetInvoiceResult;
}

export interface PaymentExecutionResult {
  paymentHash: string;
  status: PaymentStatus | "Uncertain";
  feeShannons: bigint;
  feeCkb: string;
  idempotentReplay: boolean;
  failedError?: string | null;
}

export interface SendPaymentInput {
  invoice: string;
  idempotencyKey?: string;
  maxFeeCkb?: string;
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
}

/**
 * Extracts expiry seconds from Fiber invoice `attrs` (defaults to 3600s if absent).
 */
export function extractInvoiceExpirySeconds(invoice: InvoiceData): number {
  for (const attr of extractInvoiceAttrs(invoice)) {
    if ("expiry_time" in attr && typeof attr.expiry_time === "string") {
      return Number(fromHexQuantity(attr.expiry_time));
    }
    if ("expiry_time" in attr && typeof attr.expiry_time === "number") {
      return attr.expiry_time;
    }
  }
  return 3600;
}

export function computeInvoiceExpiryMs(invoice: InvoiceData): number {
  const tsRaw = fromHexQuantity(extractInvoiceTimestamp(invoice));
  // Fiber timestamps are in nanoseconds or seconds depending on version; normalize safely
  let createdMs: number;
  if (tsRaw > 10n ** 15n) {
    createdMs = Number(tsRaw / 1_000_000n);
  } else if (tsRaw > 10n ** 12n) {
    createdMs = Number(tsRaw);
  } else {
    createdMs = Number(tsRaw * 1000n);
  }
  const expirySec = extractInvoiceExpirySeconds(invoice);
  return createdMs + expirySec * 1000;
}

export class FiberPaymentService {
  readonly client: FiberRpcClient;
  private readonly nowFn: () => number;
  private readonly idempotencyMap = new Map<string, string>(); // idempotencyKey -> paymentHash

  constructor(client: FiberRpcClient, nowFn: () => number = () => Date.now()) {
    this.client = client;
    this.nowFn = nowFn;
  }

  async createInvoice(input: CreateInvoiceInput): Promise<CreatedInvoiceInfo> {
    const amountShannons = ckbToShannons(input.amountCkb);
    if (amountShannons <= 0n) {
      throw new Error("Invoice amount must be greater than 0 CKB.");
    }
    const expirySeconds = input.expirySeconds ?? 3600;
    const currency = input.currency ?? "Fibt";
    const preimage = `0x${randomBytes(32).toString("hex")}`;

    const res = await this.client.newInvoice({
      amount: toHexQuantity(amountShannons),
      currency,
      payment_preimage: preimage,
      description: input.description,
      expiry: toHexQuantity(expirySeconds),
    });

    const createdAtMs = this.nowFn();
    return {
      invoiceAddress: res.invoice_address,
      paymentHash: extractPaymentHash(res.invoice),
      amountShannons,
      amountCkb: shannonsToCkb(amountShannons),
      expirySeconds,
      createdAtMs,
      expiresAtMs: createdAtMs + expirySeconds * 1000,
    };
  }

  async getInvoiceStatus(paymentHash: string): Promise<InvoiceCheckResult> {
    const raw = await this.client.getInvoice(paymentHash);
    const amountShannons = fromHexQuantity(raw.invoice.amount);
    const expiresAtMs = computeInvoiceExpiryMs(raw.invoice);
    const isExpired = raw.status === "Expired" || (raw.status === "Open" && this.nowFn() >= expiresAtMs);
    return {
      paymentHash,
      status: isExpired && raw.status === "Open" ? "Expired" : raw.status,
      amountShannons,
      amountCkb: shannonsToCkb(amountShannons),
      isExpired,
      expiresAtMs,
      raw,
    };
  }

  /**
   * Sends a payment with pre-flight invoice parsing/expiry check, application-level
   * idempotency, and safe timeout handling (never blindly resends after a timeout).
   */
  async sendPayment(input: SendPaymentInput): Promise<PaymentExecutionResult> {
    const invoiceStr = input.invoice.trim();
    if (!invoiceStr || !invoiceStr.startsWith("fib")) {
      throw new Error("Invalid Fiber invoice format (expected fibt1... / fibd1... / fibb1...).");
    }

    // 1. Application-level idempotency check BEFORE sending
    if (input.idempotencyKey && this.idempotencyMap.has(input.idempotencyKey)) {
      const existingHash = this.idempotencyMap.get(input.idempotencyKey)!;
      const existing = await this.reconcilePayment(existingHash);
      return { ...existing, idempotentReplay: true };
    }

    // 2. Parse & check expiry before touching funds
    const parsed = await this.client.parseInvoice(invoiceStr);
    const paymentHash = extractPaymentHash(parsed.invoice);
    const expiresAtMs = computeInvoiceExpiryMs(parsed.invoice);
    if (this.nowFn() >= expiresAtMs) {
      throw new Error(`Invoice ${paymentHash} is already expired.`);
    }

    // Record key immediately so concurrent/duplicate calls reconcile instead of resending
    if (input.idempotencyKey) {
      this.idempotencyMap.set(input.idempotencyKey, paymentHash);
    }

    // 3. Submit payment via Fiber RPC
    let initial: PaymentResult;
    try {
      const req: { invoice: string; max_fee_amount?: string } = { invoice: invoiceStr };
      if (input.maxFeeCkb) {
        req.max_fee_amount = toHexQuantity(ckbToShannons(input.maxFeeCkb));
      }
      initial = await this.client.sendPayment(req);
    } catch (err) {
      if (err instanceof FiberRpcError && err.isTimeout) {
        // NEVER blindly resend after a timeout: mark as Uncertain and reconcile via get_payment
        return {
          paymentHash,
          status: "Uncertain",
          feeShannons: 0n,
          feeCkb: "0",
          idempotentReplay: false,
          failedError: err.message,
        };
      }
      throw err;
    }

    if (initial.status === "Success" || initial.status === "Failed") {
      const fee = fromHexQuantity(initial.fee);
      return {
        paymentHash: initial.payment_hash,
        status: initial.status,
        feeShannons: fee,
        feeCkb: shannonsToCkb(fee),
        idempotentReplay: false,
        failedError: initial.failed_error,
      };
    }

    // 4. Poll payment status until terminal state or pollTimeoutMs
    const pollTimeoutMs = input.pollTimeoutMs ?? 20_000;
    const pollIntervalMs = input.pollIntervalMs ?? 500;
    const deadline = this.nowFn() + pollTimeoutMs;

    while (this.nowFn() < deadline) {
      const latest = await this.client.getPayment(paymentHash);
      if (latest.status === "Success" || latest.status === "Failed") {
        const fee = fromHexQuantity(latest.fee);
        return {
          paymentHash: latest.payment_hash,
          status: latest.status,
          feeShannons: fee,
          feeCkb: shannonsToCkb(fee),
          idempotentReplay: false,
          failedError: latest.failed_error,
        };
      }
      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }

    return {
      paymentHash,
      status: "Uncertain",
      feeShannons: 0n,
      feeCkb: "0",
      idempotentReplay: false,
      failedError: `Payment still pending after ${pollTimeoutMs}ms; reconcile via get_payment before retrying.`,
    };
  }

  /**
   * Reconciles an uncertain or pending payment by querying `get_payment` without resending.
   */
  async reconcilePayment(paymentHash: string): Promise<PaymentExecutionResult> {
    const latest = await this.client.getPayment(paymentHash);
    const fee = fromHexQuantity(latest.fee);
    return {
      paymentHash: latest.payment_hash,
      status: latest.status,
      feeShannons: fee,
      feeCkb: shannonsToCkb(fee),
      idempotentReplay: false,
      failedError: latest.failed_error,
    };
  }
}
