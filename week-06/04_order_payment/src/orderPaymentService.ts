import { randomUUID } from "node:crypto";
import { FiberPaymentService } from "../../02_payment_service/src/paymentService.js";
import { OrderStore, type OrderRecord } from "./orderStore.js";

export interface CreateOrderInput {
  productName: string;
  amountCkb: string | number;
  expirySeconds?: number;
}

export class OrderPaymentService {
  private readonly store: OrderStore;
  private readonly merchantPayments: FiberPaymentService;
  private readonly nowFn: () => number;

  constructor(
    store: OrderStore,
    merchantPayments: FiberPaymentService,
    nowFn: () => number = () => Date.now()
  ) {
    this.store = store;
    this.merchantPayments = merchantPayments;
    this.nowFn = nowFn;
  }

  async createOrder(input: CreateOrderInput): Promise<OrderRecord> {
    const productName = input.productName.trim();
    if (!productName) {
      throw new Error("Product name is required.");
    }
    const orderId = `ORD-${randomUUID().slice(0, 8).toUpperCase()}`;
    const invoiceInfo = await this.merchantPayments.createInvoice({
      amountCkb: input.amountCkb,
      description: `${orderId}: ${productName}`,
      expirySeconds: input.expirySeconds ?? 900,
    });

    const record: OrderRecord = {
      orderId,
      productName,
      amountShannons: invoiceInfo.amountShannons.toString(),
      amountCkb: invoiceInfo.amountCkb,
      invoice: invoiceInfo.invoiceAddress,
      paymentHash: invoiceInfo.paymentHash,
      paymentStatus: "pending",
      fulfilled: false,
      createdAt: invoiceInfo.createdAtMs,
      expiresAt: invoiceInfo.expiresAtMs,
      paidAt: null,
      fulfilledAt: null,
    };

    this.store.insert(record);
    return record;
  }

  getOrder(orderId: string): OrderRecord | null {
    return this.store.getById(orderId);
  }

  listOrders(): OrderRecord[] {
    return this.store.listAll();
  }

  /**
   * Authoritatively verifies an order's settlement status directly with the merchant Fiber node.
   * Never trusts any frontend claim that the order has been paid.
   */
  async verifyOrderPayment(
    orderId: string,
    claimedPaymentHash?: string
  ): Promise<OrderRecord> {
    const order = this.store.getById(orderId);
    if (!order) {
      throw new Error(`Order not found: ${orderId}`);
    }

    // Reject forged or mismatched payment association
    if (claimedPaymentHash && claimedPaymentHash !== order.paymentHash) {
      throw new Error(
        `Incorrect payment association: expected payment_hash ${order.paymentHash}, got ${claimedPaymentHash}`
      );
    }

    if (order.paymentStatus === "paid") {
      return order;
    }

    const inv = await this.merchantPayments.getInvoiceStatus(order.paymentHash);

    // Verify invoice identity and expected amount before marking paid
    if (inv.raw.invoice_address !== order.invoice) {
      throw new Error("Invoice address mismatch between order record and Fiber node.");
    }
    if (inv.amountShannons.toString() !== order.amountShannons) {
      throw new Error(
        `Invoice amount mismatch: expected ${order.amountShannons} shannons, got ${inv.amountShannons.toString()}`
      );
    }

    if (inv.status === "Paid") {
      this.store.updatePaymentStatus(orderId, "paid", this.nowFn());
    } else if (inv.status === "Expired" || inv.isExpired || this.nowFn() >= order.expiresAt) {
      this.store.updatePaymentStatus(orderId, "expired", null);
    } else if (inv.status === "Cancelled") {
      this.store.updatePaymentStatus(orderId, "failed", null);
    }

    return this.store.getById(orderId)!;
  }

  /**
   * Fulfills an order ONLY after verified Fiber settlement, and prevents duplicate fulfilment.
   */
  async fulfillOrder(orderId: string): Promise<OrderRecord> {
    const verified = await this.verifyOrderPayment(orderId);
    if (verified.paymentStatus !== "paid") {
      throw new Error(
        `Cannot fulfill order ${orderId}: payment status is '${verified.paymentStatus}' (must be verified 'paid').`
      );
    }

    const didFulfill = this.store.markFulfilledAtomic(orderId, this.nowFn());
    if (!didFulfill) {
      throw new Error(`Duplicate fulfilment blocked: order ${orderId} has already been fulfilled.`);
    }

    return this.store.getById(orderId)!;
  }

  /**
   * Reconciles all pending orders stored in SQLite (used on startup after restarts).
   */
  async reconcilePendingOrders(): Promise<OrderRecord[]> {
    const pending = this.store.listPending();
    const updated: OrderRecord[] = [];
    for (const order of pending) {
      updated.push(await this.verifyOrderPayment(order.orderId));
    }
    return updated;
  }
}
