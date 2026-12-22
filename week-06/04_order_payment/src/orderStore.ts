import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type OrderPaymentStatus = "pending" | "paid" | "expired" | "failed";

export interface OrderRecord {
  orderId: string;
  productName: string;
  amountShannons: string;
  amountCkb: string;
  invoice: string;
  paymentHash: string;
  paymentStatus: OrderPaymentStatus;
  fulfilled: boolean;
  createdAt: number;
  expiresAt: number;
  paidAt: number | null;
  fulfilledAt: number | null;
}

interface OrderRow {
  order_id: string;
  product_name: string;
  amount_shannons: string;
  amount_ckb: string;
  invoice: string;
  payment_hash: string;
  payment_status: OrderPaymentStatus;
  fulfilled: number;
  created_at: number;
  expires_at: number;
  paid_at: number | null;
  fulfilled_at: number | null;
}

function rowToRecord(row: OrderRow): OrderRecord {
  return {
    orderId: row.order_id,
    productName: row.product_name,
    amountShannons: row.amount_shannons,
    amountCkb: row.amount_ckb,
    invoice: row.invoice,
    paymentHash: row.payment_hash,
    paymentStatus: row.payment_status,
    fulfilled: row.fulfilled === 1,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    fulfilledAt: row.fulfilled_at,
  };
}

export class OrderStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS orders (
        order_id TEXT PRIMARY KEY,
        product_name TEXT NOT NULL,
        amount_shannons TEXT NOT NULL,
        amount_ckb TEXT NOT NULL,
        invoice TEXT NOT NULL,
        payment_hash TEXT NOT NULL UNIQUE,
        payment_status TEXT NOT NULL,
        fulfilled INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        paid_at INTEGER,
        fulfilled_at INTEGER
      );
    `);
  }

  insert(order: OrderRecord): void {
    const stmt = this.db.prepare(`
      INSERT INTO orders (
        order_id, product_name, amount_shannons, amount_ckb,
        invoice, payment_hash, payment_status, fulfilled,
        created_at, expires_at, paid_at, fulfilled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      order.orderId,
      order.productName,
      order.amountShannons,
      order.amountCkb,
      order.invoice,
      order.paymentHash,
      order.paymentStatus,
      order.fulfilled ? 1 : 0,
      order.createdAt,
      order.expiresAt,
      order.paidAt,
      order.fulfilledAt
    );
  }

  getById(orderId: string): OrderRecord | null {
    const row = this.db
      .prepare("SELECT * FROM orders WHERE order_id = ?")
      .get(orderId) as OrderRow | undefined;
    return row ? rowToRecord(row) : null;
  }

  listAll(): OrderRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM orders ORDER BY created_at DESC")
      .all() as unknown as OrderRow[];
    return rows.map(rowToRecord);
  }

  listPending(): OrderRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM orders WHERE payment_status = 'pending' ORDER BY created_at ASC")
      .all() as unknown as OrderRow[];
    return rows.map(rowToRecord);
  }

  updatePaymentStatus(orderId: string, status: OrderPaymentStatus, paidAt: number | null): void {
    this.db
      .prepare("UPDATE orders SET payment_status = ?, paid_at = COALESCE(paid_at, ?) WHERE order_id = ?")
      .run(status, paidAt, orderId);
  }

  /**
   * Atomically marks a paid order as fulfilled ONLY if it has not been fulfilled yet.
   * Returns true if this call performed the fulfilment, false if already fulfilled or not paid.
   */
  markFulfilledAtomic(orderId: string, fulfilledAt: number): boolean {
    const res = this.db
      .prepare(
        "UPDATE orders SET fulfilled = 1, fulfilled_at = ? WHERE order_id = ? AND payment_status = 'paid' AND fulfilled = 0"
      )
      .run(fulfilledAt, orderId);
    return Number(res.changes) === 1;
  }

  close(): void {
    this.db.close();
  }
}
