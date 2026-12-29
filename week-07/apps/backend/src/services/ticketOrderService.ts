import { randomUUID } from "node:crypto";
import type { FiberPaymentService } from "../../../../packages/fiber/src/index.js";
import type {
  IssuanceJobRecord,
  OrderStatus,
  PaymentRecord,
  PaymentRecordStatus,
  TicketOrderRecord,
  TicketRecord,
} from "../../../../packages/shared/src/index.js";
import type { AppDatabase } from "../db.js";
import type { EventService } from "./eventService.js";

interface OrderRow {
  id: string;
  event_id: string;
  event_name?: string;
  attendee_wallet: string;
  quantity: number;
  amount_shannons: string;
  amount_ckb: string;
  currency: string;
  status: OrderStatus;
  inventory_reserved: number;
  late_settlement: number;
  expires_at: number;
  created_at: number;
  paid_at: number | null;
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

export function rowToPayment(row: PaymentRow): PaymentRecord {
  return {
    id: row.id,
    orderKind: row.order_kind,
    orderId: row.order_id,
    receiverNode: row.receiver_node,
    invoice: row.invoice,
    paymentHash: row.payment_hash,
    amountShannons: row.amount_shannons,
    amountCkb: row.amount_ckb,
    currency: row.currency,
    status: row.status,
    idempotencyKey: row.idempotency_key,
    feeShannons: row.fee_shannons,
    failedError: row.failed_error,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    verifiedAt: row.verified_at,
  };
}

export interface CreateTicketOrderInput {
  eventId: string;
  attendeeWallet: string;
  expirySeconds?: number;
}

export class TicketOrderService {
  private readonly appDb: AppDatabase;
  private readonly eventService: EventService;
  private readonly receiverPayments: FiberPaymentService;
  private readonly payerPayments: FiberPaymentService;
  private readonly receiverNodeName: string;
  private readonly defaultExpirySeconds: number;
  private readonly nowFn: () => number;

  constructor(params: {
    appDb: AppDatabase;
    eventService: EventService;
    receiverPayments: FiberPaymentService;
    payerPayments: FiberPaymentService;
    receiverNodeName: string;
    defaultExpirySeconds?: number;
    nowFn?: () => number;
  }) {
    this.appDb = params.appDb;
    this.eventService = params.eventService;
    this.receiverPayments = params.receiverPayments;
    this.payerPayments = params.payerPayments;
    this.receiverNodeName = params.receiverNodeName;
    this.defaultExpirySeconds = params.defaultExpirySeconds ?? 600;
    this.nowFn = params.nowFn ?? (() => Date.now());
  }

  private hydrateOrder(row: OrderRow): TicketOrderRecord {
    const payRow = this.appDb.db
      .prepare("SELECT * FROM payments WHERE order_kind = 'ticket' AND order_id = ?")
      .get(row.id) as PaymentRow | undefined;

    const jobRow = this.appDb.db
      .prepare("SELECT * FROM ticket_issuance_jobs WHERE order_id = ?")
      .get(row.id) as
      | {
          id: string;
          order_id: string;
          event_id: string;
          attendee_wallet: string;
          issuer_wallet: string | null;
          status: IssuanceJobRecord["status"];
          tx_hash: string | null;
          spore_id: string | null;
          state_type_id: string | null;
          attempts: number;
          last_error: string | null;
          created_at: number;
          updated_at: number;
        }
      | undefined;

    const ticketRow = this.appDb.db
      .prepare("SELECT * FROM tickets WHERE order_id = ?")
      .get(row.id) as
      | {
          id: string;
          order_id: string;
          event_id: string;
          owner_wallet: string;
          spore_id: string | null;
          state_type_id: string | null;
          mint_tx_hash: string | null;
          issuance_status: TicketRecord["issuanceStatus"];
          onchain_verified: number;
          checked_in: number;
          checked_in_at: number | null;
          onchain_checkin_tx_hash: string | null;
          created_at: number;
          updated_at: number;
        }
      | undefined;

    return {
      id: row.id,
      eventId: row.event_id,
      eventName: row.event_name,
      attendeeWallet: row.attendee_wallet,
      quantity: row.quantity,
      amountShannons: row.amount_shannons,
      amountCkb: row.amount_ckb,
      currency: row.currency,
      status: row.status,
      inventoryReserved: row.inventory_reserved === 1,
      lateSettlement: row.late_settlement === 1,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      paidAt: row.paid_at,
      payment: payRow ? rowToPayment(payRow) : null,
      issuanceJob: jobRow
        ? {
            id: jobRow.id,
            orderId: jobRow.order_id,
            eventId: jobRow.event_id,
            attendeeWallet: jobRow.attendee_wallet,
            issuerWallet: jobRow.issuer_wallet,
            status: jobRow.status,
            txHash: jobRow.tx_hash,
            sporeId: jobRow.spore_id,
            stateTypeId: jobRow.state_type_id,
            attempts: jobRow.attempts,
            lastError: jobRow.last_error,
            createdAt: jobRow.created_at,
            updatedAt: jobRow.updated_at,
          }
        : null,
      ticket: ticketRow
        ? {
            id: ticketRow.id,
            orderId: ticketRow.order_id,
            eventId: ticketRow.event_id,
            ownerWallet: ticketRow.owner_wallet,
            sporeId: ticketRow.spore_id,
            stateTypeId: ticketRow.state_type_id,
            mintTxHash: ticketRow.mint_tx_hash,
            issuanceStatus: ticketRow.issuance_status,
            onchainVerified: ticketRow.onchain_verified === 1,
            checkedIn: ticketRow.checked_in === 1,
            checkedInAt: ticketRow.checked_in_at,
            onchainCheckinTxHash: ticketRow.onchain_checkin_tx_hash,
            createdAt: ticketRow.created_at,
            updatedAt: ticketRow.updated_at,
          }
        : null,
    };
  }

  async createTicketOrder(input: CreateTicketOrderInput): Promise<TicketOrderRecord> {
    const attendeeWallet = input.attendeeWallet.trim();
    if (!attendeeWallet.startsWith("ckt1") || attendeeWallet.length < 20) {
      throw new Error("A valid CKB Testnet attendee wallet address (ckt1...) is required.");
    }

    // Release stale expired reservations before attempting atomic reservation
    this.eventService.releaseExpiredReservations();

    const event = this.eventService.getEvent(input.eventId);
    if (!event) throw new Error(`Event not found: ${input.eventId}`);
    if (event.status !== "Published") {
      throw new Error(`Event '${event.name}' is not open for ticket sales (status: ${event.status}).`);
    }

    // Reserve seat before requesting Fiber invoice
    const reserved = this.eventService.reserveTicketAtomic(event.id, 1);
    if (!reserved) {
      throw new Error(`Event '${event.name}' is sold out.`);
    }

    const orderId = `TORD-${randomUUID().slice(0, 8).toUpperCase()}`;
    const expirySeconds = input.expirySeconds ?? this.defaultExpirySeconds;

    let invoiceInfo;
    try {
      invoiceInfo = await this.receiverPayments.createInvoice({
        amountCkb: event.priceCkb,
        description: `${orderId} | ${event.name}`,
        expirySeconds,
        currency: "Fibt",
      });
    } catch (err) {
      // Roll back ticket reservation if Fiber invoice creation fails
      this.eventService.releaseTicketAtomic(event.id, 1);
      throw err;
    }

    const now = this.nowFn();
    const paymentId = `PAY-${randomUUID().slice(0, 8).toUpperCase()}`;

    this.appDb.db.exec("BEGIN");
    try {
      const tt = this.appDb.db
        .prepare("SELECT id FROM ticket_types WHERE event_id = ? LIMIT 1")
        .get(event.id) as { id: string } | undefined;

      this.appDb.db
        .prepare(`
          INSERT INTO orders (
            id, event_id, ticket_type_id, attendee_wallet, quantity,
            amount_shannons, amount_ckb, currency, status,
            inventory_reserved, late_settlement, expires_at, created_at, paid_at
          ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'Pending', 1, 0, ?, ?, NULL)
        `)
        .run(
          orderId,
          event.id,
          tt?.id ?? null,
          attendeeWallet,
          invoiceInfo.amountShannons.toString(),
          invoiceInfo.amountCkb,
          invoiceInfo.currency,
          invoiceInfo.expiresAtMs,
          now
        );

      this.appDb.db
        .prepare(`
          INSERT INTO payments (
            id, order_kind, order_id, receiver_node, invoice, payment_hash,
            amount_shannons, amount_ckb, currency, status, idempotency_key,
            fee_shannons, failed_error, expires_at, created_at, verified_at
          ) VALUES (?, 'ticket', ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, NULL, NULL, ?, ?, NULL)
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
          `ticket:${orderId}`,
          invoiceInfo.expiresAtMs,
          now
        );

      this.appDb.logAudit("attendee", "order.create", "order", orderId, {
        eventId: event.id,
        attendeeWallet,
        amountCkb: invoiceInfo.amountCkb,
        paymentHash: invoiceInfo.paymentHash,
      });
      this.appDb.db.exec("COMMIT");
    } catch (err) {
      this.appDb.db.exec("ROLLBACK");
      this.eventService.releaseTicketAtomic(event.id, 1);
      throw err;
    }

    return this.getOrder(orderId)!;
  }

  getOrder(orderId: string): TicketOrderRecord | null {
    const row = this.appDb.db
      .prepare(`
        SELECT o.*, e.name AS event_name
        FROM orders o
        JOIN events e ON e.id = o.event_id
        WHERE o.id = ?
      `)
      .get(orderId) as OrderRow | undefined;
    return row ? this.hydrateOrder(row) : null;
  }

  listOrders(eventId?: string): TicketOrderRecord[] {
    const rows = (
      eventId
        ? this.appDb.db
            .prepare(`
              SELECT o.*, e.name AS event_name
              FROM orders o
              JOIN events e ON e.id = o.event_id
              WHERE o.event_id = ?
              ORDER BY o.created_at DESC
            `)
            .all(eventId)
        : this.appDb.db
            .prepare(`
              SELECT o.*, e.name AS event_name
              FROM orders o
              JOIN events e ON e.id = o.event_id
              ORDER BY o.created_at DESC
            `)
            .all()
    ) as unknown as OrderRow[];
    return rows.map((r) => this.hydrateOrder(r));
  }

  // Pay ticket invoice from local Testnet payer node with order-level idempotency.
  async payWithTestnetNode(orderId: string): Promise<{
    order: TicketOrderRecord;
    paymentResult: {
      paymentHash: string;
      status: string;
      feeCkb: string;
      idempotentReplay: boolean;
      failedError?: string | null;
    };
  }> {
    const order = this.getOrder(orderId);
    if (!order || !order.payment) {
      throw new Error(`Ticket order not found: ${orderId}`);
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
    if (order.status === "Expired" || order.status === "Cancelled") {
      throw new Error(`Order ${orderId} cannot be paid (status: ${order.status}).`);
    }

    const res = await this.payerPayments.sendPayment({
      invoice: order.payment.invoice,
      idempotencyKey: order.payment.idempotencyKey ?? `ticket:${order.id}`,
    });

    this.appDb.db
      .prepare("UPDATE payments SET fee_shannons = ?, failed_error = ? WHERE id = ?")
      .run(res.feeShannons.toString(), res.failedError ?? null, order.payment.id);

    if (res.status === "Uncertain") {
      this.appDb.db
        .prepare("UPDATE payments SET status = 'Uncertain', failed_error = ? WHERE id = ?")
        .run(res.failedError ?? "Payment status uncertain after timeout", order.payment.id);
      return {
        order: this.getOrder(orderId)!,
        paymentResult: {
          paymentHash: res.paymentHash,
          status: res.status,
          feeCkb: res.feeCkb,
          idempotentReplay: res.idempotentReplay,
          failedError: res.failedError,
        },
      };
    }

    if (res.status === "Failed") {
      this.appDb.db
        .prepare("UPDATE payments SET status = 'Failed', failed_error = ? WHERE id = ?")
        .run(res.failedError ?? "Fiber payment failed", order.payment.id);
      return {
        order: this.getOrder(orderId)!,
        paymentResult: {
          paymentHash: res.paymentHash,
          status: res.status,
          feeCkb: res.feeCkb,
          idempotentReplay: res.idempotentReplay,
          failedError: res.failedError,
        },
      };
    }

    // Verify settlement directly on the receiver Fiber node before marking Paid
    const verified = await this.verifyOrderSettlement(orderId, res.paymentHash);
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

  // Verify settlement against receiver node (hash, invoice, amount, currency, Paid).
  async verifyOrderSettlement(
    orderId: string,
    claimedPaymentHash?: string
  ): Promise<TicketOrderRecord> {
    const order = this.getOrder(orderId);
    if (!order || !order.payment) {
      throw new Error(`Ticket order not found: ${orderId}`);
    }

    if (claimedPaymentHash && claimedPaymentHash !== order.payment.paymentHash) {
      throw new Error(
        `Incorrect payment association: expected payment_hash ${order.payment.paymentHash}, got ${claimedPaymentHash}`
      );
    }

    if (order.status === "Paid") {
      return order;
    }

    if (order.payment.receiverNode !== this.receiverNodeName) {
      throw new Error(
        `Receiver node mismatch: expected ${this.receiverNodeName}, record has ${order.payment.receiverNode}`
      );
    }

    const inv = await this.receiverPayments.getInvoiceStatus(order.payment.paymentHash);

    if (inv.raw.invoice_address !== order.payment.invoice) {
      throw new Error("Invoice address mismatch between order record and receiver Fiber node.");
    }
    if (inv.amountShannons.toString() !== order.amountShannons) {
      throw new Error(
        `Invoice amount mismatch: expected ${order.amountShannons} shannons, got ${inv.amountShannons.toString()}`
      );
    }
    if (inv.currency !== order.currency) {
      throw new Error(`Invoice currency mismatch: expected ${order.currency}, got ${inv.currency}`);
    }

    const now = this.nowFn();

    if (inv.status === "Paid") {
      // Never discard a confirmed payment even if local reservation expired earlier
      const wasExpired = order.status === "Expired" || !order.inventoryReserved;
      this.appDb.db.exec("BEGIN IMMEDIATE");
      try {
        if (wasExpired) {
          // Try to re-consume 1 seat if available; otherwise still honor confirmed payment & flag late_settlement
          this.eventService.reserveTicketAtomic(order.eventId, 1);
        }

        this.appDb.db
          .prepare(`
            UPDATE orders
            SET status = 'Paid',
                inventory_reserved = 1,
                late_settlement = ?,
                paid_at = COALESCE(paid_at, ?)
            WHERE id = ?
          `)
          .run(wasExpired ? 1 : 0, now, order.id);

        this.appDb.db
          .prepare(`
            UPDATE payments
            SET status = 'Paid', verified_at = COALESCE(verified_at, ?), failed_error = NULL
            WHERE id = ?
          `)
          .run(now, order.payment.id);

        // Automatically queue one persistent ticket issuance job per paid order
        this.appDb.db
          .prepare(`
            INSERT OR IGNORE INTO ticket_issuance_jobs (
              id, order_id, event_id, attendee_wallet, issuer_wallet,
              status, tx_hash, spore_id, state_type_id, attempts, last_error, created_at, updated_at
            ) VALUES (?, ?, ?, ?, NULL, 'AwaitingSignature', NULL, NULL, NULL, 0, NULL, ?, ?)
          `)
          .run(
            `JOB-${randomUUID().slice(0, 8).toUpperCase()}`,
            order.id,
            order.eventId,
            order.attendeeWallet,
            now,
            now
          );

        this.appDb.logAudit("system", "order.payment_verified", "order", order.id, {
          paymentHash: order.payment.paymentHash,
          amountCkb: order.amountCkb,
          lateSettlement: wasExpired,
        });
        this.appDb.db.exec("COMMIT");
      } catch (err) {
        this.appDb.db.exec("ROLLBACK");
        throw err;
      }
      return this.getOrder(orderId)!;
    }

    if (inv.status === "Expired" || inv.isExpired || now >= order.expiresAt) {
      this.appDb.db.exec("BEGIN IMMEDIATE");
      try {
        const res = this.appDb.db
          .prepare(`
            UPDATE orders
            SET status = 'Expired', inventory_reserved = 0
            WHERE id = ? AND status = 'Pending'
          `)
          .run(order.id);
        if (Number(res.changes) === 1 && order.inventoryReserved) {
          this.eventService.releaseTicketAtomic(order.eventId, order.quantity);
        }
        this.appDb.db
          .prepare("UPDATE payments SET status = 'Expired' WHERE id = ? AND status != 'Paid'")
          .run(order.payment.id);
        this.appDb.db.exec("COMMIT");
      } catch (err) {
        this.appDb.db.exec("ROLLBACK");
        throw err;
      }
    } else if (inv.status === "Cancelled") {
      this.appDb.db.exec("BEGIN IMMEDIATE");
      try {
        const res = this.appDb.db
          .prepare(`
            UPDATE orders
            SET status = 'Cancelled', inventory_reserved = 0
            WHERE id = ? AND status = 'Pending'
          `)
          .run(order.id);
        if (Number(res.changes) === 1 && order.inventoryReserved) {
          this.eventService.releaseTicketAtomic(order.eventId, order.quantity);
        }
        this.appDb.db
          .prepare("UPDATE payments SET status = 'Failed' WHERE id = ? AND status != 'Paid'")
          .run(order.payment.id);
        this.appDb.db.exec("COMMIT");
      } catch (err) {
        this.appDb.db.exec("ROLLBACK");
        throw err;
      }
    }

    return this.getOrder(orderId)!;
  }

  async reconcilePendingOrders(): Promise<TicketOrderRecord[]> {
    const pendingRows = this.appDb.db
      .prepare("SELECT id FROM orders WHERE status = 'Pending' ORDER BY created_at ASC")
      .all() as Array<{ id: string }>;
    const results: TicketOrderRecord[] = [];
    for (const row of pendingRows) {
      try {
        results.push(await this.verifyOrderSettlement(row.id));
      } catch {
        // Leave pending if Fiber node is temporarily offline during startup
      }
    }
    return results;
  }
}
