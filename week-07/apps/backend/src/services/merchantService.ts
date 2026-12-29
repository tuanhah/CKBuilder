import { randomUUID } from "node:crypto";
import type { FiberPaymentService } from "../../../../packages/fiber/src/index.js";
import {
  shannonsToCkb,
  type MerchantOrderRecord,
  type OrderStatus,
  type PaymentRecordStatus,
  type RevenueSummary,
} from "../../../../packages/shared/src/index.js";
import type { AppDatabase } from "../db.js";
import { rowToPayment } from "./ticketOrderService.js";

interface MerchantOrderRow {
  id: string;
  event_id: string | null;
  product_name: string;
  amount_shannons: string;
  amount_ckb: string;
  currency: string;
  receiver_node: string;
  status: OrderStatus;
  fulfilled: number;
  expires_at: number;
  created_at: number;
  paid_at: number | null;
  fulfilled_at: number | null;
}

interface PaymentRow {
  id: string;
  order_kind: "ticket" | "merchant";
  order_id: string;
  receiver_node: string;
  invoice: string;
  payment_hash: string;
  amount_shannons: string;
  amount_ckb: string;
  currency: string;
  status: PaymentRecordStatus;
  idempotency_key: string | null;
  fee_shannons: string | null;
  failed_error: string | null;
  expires_at: number;
  created_at: number;
  verified_at: number | null;
}

export const DEFAULT_MERCHANT_PRODUCTS = [
  { name: "Water", priceCkb: "2" },
  { name: "Coffee", priceCkb: "5" },
  { name: "Event Merchandise", priceCkb: "10" },
] as const;

export class MerchantService {
  private readonly appDb: AppDatabase;
  private readonly receiverPayments: FiberPaymentService;
  private readonly payerPayments: FiberPaymentService;
  private readonly receiverNodeName: string;
  private readonly defaultExpirySeconds: number;
  private readonly nowFn: () => number;

  constructor(params: {
    appDb: AppDatabase;
    receiverPayments: FiberPaymentService;
    payerPayments: FiberPaymentService;
    receiverNodeName: string;
    defaultExpirySeconds?: number;
    nowFn?: () => number;
  }) {
    this.appDb = params.appDb;
    this.receiverPayments = params.receiverPayments;
    this.payerPayments = params.payerPayments;
    this.receiverNodeName = params.receiverNodeName;
    this.defaultExpirySeconds = params.defaultExpirySeconds ?? 600;
    this.nowFn = params.nowFn ?? (() => Date.now());
  }

  private hydrate(row: MerchantOrderRow): MerchantOrderRecord {
    const payRow = this.appDb.db
      .prepare("SELECT * FROM payments WHERE order_kind = 'merchant' AND order_id = ?")
      .get(row.id) as PaymentRow | undefined;

    return {
      id: row.id,
      eventId: row.event_id,
      productName: row.product_name,
      amountShannons: row.amount_shannons,
      amountCkb: row.amount_ckb,
      currency: row.currency,
      receiverNode: row.receiver_node,
      status: row.status,
      fulfilled: row.fulfilled === 1,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      paidAt: row.paid_at,
      fulfilledAt: row.fulfilled_at,
      payment: payRow ? rowToPayment(payRow) : null,
    };
  }

  async createMerchantOrder(input: {
    productName: string;
    amountCkb: string | number;
    eventId?: string | null;
    expirySeconds?: number;
  }): Promise<MerchantOrderRecord> {
    const productName = input.productName.trim();
    if (!productName) throw new Error("Product name is required.");

    const orderId = `MORD-${randomUUID().slice(0, 8).toUpperCase()}`;
    const invoiceInfo = await this.receiverPayments.createInvoice({
      amountCkb: input.amountCkb,
      description: `${orderId} | On-site: ${productName}`,
      expirySeconds: input.expirySeconds ?? this.defaultExpirySeconds,
      currency: "Fibt",
    });

    const now = this.nowFn();
    const paymentId = `PAY-${randomUUID().slice(0, 8).toUpperCase()}`;

    this.appDb.db.exec("BEGIN");
    try {
      this.appDb.db
        .prepare(`
          INSERT INTO merchant_orders (
            id, event_id, product_name, amount_shannons, amount_ckb,
            currency, receiver_node, status, fulfilled, expires_at, created_at, paid_at, fulfilled_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', 0, ?, ?, NULL, NULL)
        `)
        .run(
          orderId,
          input.eventId ?? null,
          productName,
          invoiceInfo.amountShannons.toString(),
          invoiceInfo.amountCkb,
          invoiceInfo.currency,
          this.receiverNodeName,
          invoiceInfo.expiresAtMs,
          now
        );

      this.appDb.db
        .prepare(`
          INSERT INTO payments (
            id, order_kind, order_id, receiver_node, invoice, payment_hash,
            amount_shannons, amount_ckb, currency, status, idempotency_key,
            fee_shannons, failed_error, expires_at, created_at, verified_at
          ) VALUES (?, 'merchant', ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, NULL, NULL, ?, ?, NULL)
        `)
        .run(
          paymentId,
          orderId,
          this.receiverNodeName,
          invoiceInfo.invoiceAddress,
          invoiceInfo.paymentHash,
          invoiceInfo.amountShannons.toString(),
          invoiceInfo.amountCkb,
          invoiceInfo.currency,
          `merchant:${orderId}`,
          invoiceInfo.expiresAtMs,
          now
        );

      this.appDb.logAudit("merchant", "merchant_order.create", "merchant_order", orderId, {
        productName,
        amountCkb: invoiceInfo.amountCkb,
        paymentHash: invoiceInfo.paymentHash,
      });
      this.appDb.db.exec("COMMIT");
    } catch (err) {
      this.appDb.db.exec("ROLLBACK");
      throw err;
    }

    return this.getMerchantOrder(orderId)!;
  }

  getMerchantOrder(orderId: string): MerchantOrderRecord | null {
    const row = this.appDb.db
      .prepare("SELECT * FROM merchant_orders WHERE id = ?")
      .get(orderId) as MerchantOrderRow | undefined;
    return row ? this.hydrate(row) : null;
  }

  listMerchantOrders(): MerchantOrderRecord[] {
    const rows = this.appDb.db
      .prepare("SELECT * FROM merchant_orders ORDER BY created_at DESC")
      .all() as unknown as MerchantOrderRow[];
    return rows.map((r) => this.hydrate(r));
  }

  async payWithTestnetNode(orderId: string): Promise<{
    order: MerchantOrderRecord;
    paymentResult: {
      paymentHash: string;
      status: string;
      feeCkb: string;
      idempotentReplay: boolean;
      failedError?: string | null;
    };
  }> {
    const order = this.getMerchantOrder(orderId);
    if (!order || !order.payment) {
      throw new Error(`Merchant order not found: ${orderId}`);
    }
    if (order.status === "Paid") {
      return {
        order,
        paymentResult: {
          paymentHash: order.payment.paymentHash,
          status: "Success",
          feeCkb: "0",
          idempotentReplay: true,
        },
      };
    }

    const res = await this.payerPayments.sendPayment({
      invoice: order.payment.invoice,
      idempotencyKey: order.payment.idempotencyKey ?? `merchant:${order.id}`,
    });

    this.appDb.db
      .prepare("UPDATE payments SET fee_shannons = ?, failed_error = ? WHERE id = ?")
      .run(res.feeShannons.toString(), res.failedError ?? null, order.payment.id);

    if (res.status === "Success") {
      const verified = await this.verifyMerchantSettlement(orderId, res.paymentHash);
      return {
        order: verified,
        paymentResult: {
          paymentHash: res.paymentHash,
          status: res.status,
          feeCkb: res.feeCkb,
          idempotentReplay: res.idempotentReplay,
          failedError: res.failedError,
        },
      };
    }

    return {
      order: this.getMerchantOrder(orderId)!,
      paymentResult: {
        paymentHash: res.paymentHash,
        status: res.status,
        feeCkb: res.feeCkb,
        idempotentReplay: res.idempotentReplay,
        failedError: res.failedError,
      },
    };
  }

  async verifyMerchantSettlement(
    orderId: string,
    claimedPaymentHash?: string
  ): Promise<MerchantOrderRecord> {
    const order = this.getMerchantOrder(orderId);
    if (!order || !order.payment) {
      throw new Error(`Merchant order not found: ${orderId}`);
    }

    if (claimedPaymentHash && claimedPaymentHash !== order.payment.paymentHash) {
      throw new Error(
        `Incorrect payment association: expected ${order.payment.paymentHash}, got ${claimedPaymentHash}`
      );
    }

    if (order.status === "Paid") {
      return order;
    }

    const inv = await this.receiverPayments.getInvoiceStatus(order.payment.paymentHash);
    if (inv.raw.invoice_address !== order.payment.invoice) {
      throw new Error("Merchant invoice mismatch.");
    }
    if (inv.amountShannons.toString() !== order.amountShannons) {
      throw new Error(
        `Merchant invoice amount mismatch: expected ${order.amountShannons}, got ${inv.amountShannons.toString()}`
      );
    }
    if (inv.currency !== order.currency) {
      throw new Error(`Merchant invoice currency mismatch: expected ${order.currency}, got ${inv.currency}`);
    }

    const now = this.nowFn();
    if (inv.status === "Paid") {
      this.appDb.db.exec("BEGIN IMMEDIATE");
      try {
        this.appDb.db
          .prepare("UPDATE merchant_orders SET status = 'Paid', paid_at = COALESCE(paid_at, ?) WHERE id = ?")
          .run(now, order.id);
        this.appDb.db
          .prepare("UPDATE payments SET status = 'Paid', verified_at = COALESCE(verified_at, ?) WHERE id = ?")
          .run(now, order.payment.id);
        this.appDb.logAudit("system", "merchant_order.payment_verified", "merchant_order", order.id, {
          paymentHash: order.payment.paymentHash,
          amountCkb: order.amountCkb,
        });
        this.appDb.db.exec("COMMIT");
      } catch (err) {
        this.appDb.db.exec("ROLLBACK");
        throw err;
      }
    } else if (inv.status === "Expired" || inv.isExpired || now >= order.expiresAt) {
      this.appDb.db
        .prepare("UPDATE merchant_orders SET status = 'Expired' WHERE id = ? AND status = 'Pending'")
        .run(order.id);
      this.appDb.db
        .prepare("UPDATE payments SET status = 'Expired' WHERE id = ? AND status != 'Paid'")
        .run(order.payment.id);
    }

    return this.getMerchantOrder(orderId)!;
  }

  // Mark a Paid merchant order as fulfilled once.
  async fulfillMerchantOrder(orderId: string): Promise<MerchantOrderRecord> {
    const verified = await this.verifyMerchantSettlement(orderId);
    if (verified.status !== "Paid") {
      throw new Error(
        `Cannot fulfill merchant order ${orderId}: status is '${verified.status}' (must be Paid).`
      );
    }

    const now = this.nowFn();
    const res = this.appDb.db
      .prepare(`
        UPDATE merchant_orders
        SET fulfilled = 1, fulfilled_at = ?
        WHERE id = ? AND status = 'Paid' AND fulfilled = 0
      `)
      .run(now, orderId);

    if (Number(res.changes) !== 1) {
      throw new Error(`Duplicate merchant fulfilment blocked for order ${orderId}.`);
    }

    this.appDb.logAudit("merchant", "merchant_order.fulfilled", "merchant_order", orderId, {
      productName: verified.productName,
    });
    return this.getMerchantOrder(orderId)!;
  }

  // Sum confirmed ticket and merchant revenue separately in shannons.
  getRevenueSummary(): RevenueSummary {
    const paidTicketRows = this.appDb.db
      .prepare("SELECT amount_shannons FROM orders WHERE status = 'Paid'")
      .all() as Array<{ amount_shannons: string }>;

    const paidMerchantRows = this.appDb.db
      .prepare("SELECT amount_shannons FROM merchant_orders WHERE status = 'Paid'")
      .all() as Array<{ amount_shannons: string }>;

    const ticketSum = paidTicketRows.reduce((acc, r) => acc + BigInt(r.amount_shannons), 0n);
    const merchantSum = paidMerchantRows.reduce((acc, r) => acc + BigInt(r.amount_shannons), 0n);

    return {
      ticketPaidCount: paidTicketRows.length,
      ticketRevenueShannons: ticketSum.toString(),
      ticketRevenueCkb: shannonsToCkb(ticketSum),
      merchantPaidCount: paidMerchantRows.length,
      merchantRevenueShannons: merchantSum.toString(),
      merchantRevenueCkb: shannonsToCkb(merchantSum),
      sharedReceiverNote: `Demo note: both ticket and merchant invoices are currently received by shared Testnet Fiber node '${this.receiverNodeName}', while revenue totals are accounted separately in SQLite.`,
    };
  }
}
