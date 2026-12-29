import { randomUUID } from "node:crypto";
import {
  ckbToShannons,
  shannonsToCkb,
  type EventRecord,
  type EventStatus,
} from "../../../../packages/shared/src/index.js";
import type { AppDatabase } from "../db.js";

interface EventRow {
  id: string;
  numeric_event_id: string;
  organiser_id: string;
  name: string;
  description: string;
  location: string;
  start_time: string;
  end_time: string;
  price_shannons: string;
  price_ckb: string;
  total_tickets: number;
  available_tickets: number;
  status: EventStatus;
  created_at: number;
  updated_at: number;
}

function rowToEvent(row: EventRow): EventRecord {
  return {
    id: row.id,
    numericEventId: row.numeric_event_id,
    organiserId: row.organiser_id,
    name: row.name,
    description: row.description,
    location: row.location,
    startTime: row.start_time,
    endTime: row.end_time,
    priceShannons: row.price_shannons,
    priceCkb: row.price_ckb,
    totalTickets: row.total_tickets,
    availableTickets: row.available_tickets,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateEventInput {
  name: string;
  description?: string;
  location: string;
  startTime: string;
  endTime: string;
  priceCkb: string | number;
  totalTickets: number;
  organiserId?: string;
}

export interface UpdateDraftEventInput {
  name?: string;
  description?: string;
  location?: string;
  startTime?: string;
  endTime?: string;
  priceCkb?: string | number;
  totalTickets?: number;
}

export class EventService {
  private readonly appDb: AppDatabase;
  private readonly nowFn: () => number;

  constructor(appDb: AppDatabase, nowFn: () => number = () => Date.now()) {
    this.appDb = appDb;
    this.nowFn = nowFn;
  }

  private validateTimes(startTime: string, endTime: string): void {
    const startMs = Date.parse(startTime);
    const endMs = Date.parse(endTime);
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      throw new Error("Invalid start_time or end_time (use ISO 8601 format).");
    }
    if (endMs <= startMs) {
      throw new Error("Event end_time must be after start_time.");
    }
  }

  createEvent(input: CreateEventInput): EventRecord {
    const name = input.name.trim();
    const location = input.location.trim();
    if (!name) throw new Error("Event name is required.");
    if (!location) throw new Error("Event location is required.");
    this.validateTimes(input.startTime, input.endTime);

    const priceShannons = ckbToShannons(input.priceCkb);
    if (priceShannons <= 0n) {
      throw new Error("Ticket price must be greater than 0 CKB.");
    }

    const totalTickets = Number(input.totalTickets);
    if (!Number.isInteger(totalTickets) || totalTickets <= 0 || totalTickets > 100_000) {
      throw new Error("Total ticket quantity must be a positive integer.");
    }

    const now = this.nowFn();
    const id = `EVT-${randomUUID().slice(0, 8).toUpperCase()}`;
    // Fits u64 for Week 05 Molecule TicketState.event_id
    const numericEventId = `${Math.floor(now / 1000)}${Math.floor(Math.random() * 900 + 100)}`;
    const organiserId = input.organiserId || "demo-organiser";
    const priceCkb = shannonsToCkb(priceShannons);

    this.appDb.db.exec("BEGIN");
    try {
      this.appDb.db
        .prepare(`
          INSERT INTO events (
            id, numeric_event_id, organiser_id, name, description, location,
            start_time, end_time, price_shannons, price_ckb,
            total_tickets, available_tickets, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?)
        `)
        .run(
          id,
          numericEventId,
          organiserId,
          name,
          (input.description || "").trim(),
          location,
          input.startTime,
          input.endTime,
          priceShannons.toString(),
          priceCkb,
          totalTickets,
          totalTickets,
          now,
          now
        );

      this.appDb.db
        .prepare(`
          INSERT INTO ticket_types (
            id, event_id, name, price_shannons, price_ckb,
            total_quantity, available_quantity, created_at
          ) VALUES (?, ?, 'Standard Admission', ?, ?, ?, ?, ?)
        `)
        .run(
          `TT-${randomUUID().slice(0, 8).toUpperCase()}`,
          id,
          priceShannons.toString(),
          priceCkb,
          totalTickets,
          totalTickets,
          now
        );

      this.appDb.logAudit("organiser", "event.create", "event", id, {
        name,
        priceCkb,
        totalTickets,
      });
      this.appDb.db.exec("COMMIT");
    } catch (err) {
      this.appDb.db.exec("ROLLBACK");
      throw err;
    }

    return this.getEvent(id)!;
  }

  updateDraftEvent(eventId: string, patch: UpdateDraftEventInput): EventRecord {
    const existing = this.getEvent(eventId);
    if (!existing) throw new Error(`Event not found: ${eventId}`);
    if (existing.status !== "Draft") {
      throw new Error(`Only Draft events can be edited (current status: ${existing.status}).`);
    }

    const name = patch.name !== undefined ? patch.name.trim() : existing.name;
    const description =
      patch.description !== undefined ? patch.description.trim() : existing.description;
    const location = patch.location !== undefined ? patch.location.trim() : existing.location;
    const startTime = patch.startTime ?? existing.startTime;
    const endTime = patch.endTime ?? existing.endTime;

    if (!name) throw new Error("Event name cannot be empty.");
    if (!location) throw new Error("Event location cannot be empty.");
    this.validateTimes(startTime, endTime);

    const priceShannons =
      patch.priceCkb !== undefined ? ckbToShannons(patch.priceCkb) : BigInt(existing.priceShannons);
    if (priceShannons <= 0n) throw new Error("Ticket price must be greater than 0 CKB.");
    const priceCkb = shannonsToCkb(priceShannons);

    const totalTickets =
      patch.totalTickets !== undefined ? Number(patch.totalTickets) : existing.totalTickets;
    if (!Number.isInteger(totalTickets) || totalTickets <= 0) {
      throw new Error("Total ticket quantity must be a positive integer.");
    }

    const now = this.nowFn();
    this.appDb.db.exec("BEGIN");
    try {
      this.appDb.db
        .prepare(`
          UPDATE events
          SET name = ?, description = ?, location = ?, start_time = ?, end_time = ?,
              price_shannons = ?, price_ckb = ?, total_tickets = ?, available_tickets = ?, updated_at = ?
          WHERE id = ? AND status = 'Draft'
        `)
        .run(
          name,
          description,
          location,
          startTime,
          endTime,
          priceShannons.toString(),
          priceCkb,
          totalTickets,
          totalTickets,
          now,
          eventId
        );

      this.appDb.db
        .prepare(`
          UPDATE ticket_types
          SET price_shannons = ?, price_ckb = ?, total_quantity = ?, available_quantity = ?
          WHERE event_id = ?
        `)
        .run(priceShannons.toString(), priceCkb, totalTickets, totalTickets, eventId);

      this.appDb.logAudit("organiser", "event.update_draft", "event", eventId, {
        name,
        priceCkb,
        totalTickets,
      });
      this.appDb.db.exec("COMMIT");
    } catch (err) {
      this.appDb.db.exec("ROLLBACK");
      throw err;
    }

    return this.getEvent(eventId)!;
  }

  publishEvent(eventId: string): EventRecord {
    const existing = this.getEvent(eventId);
    if (!existing) throw new Error(`Event not found: ${eventId}`);
    if (existing.status !== "Draft") {
      throw new Error(`Cannot publish event in status '${existing.status}' (must be Draft).`);
    }

    const now = this.nowFn();
    this.appDb.db
      .prepare("UPDATE events SET status = 'Published', updated_at = ? WHERE id = ?")
      .run(now, eventId);
    this.appDb.logAudit("organiser", "event.publish", "event", eventId, {});
    return this.getEvent(eventId)!;
  }

  updateEventStatus(eventId: string, status: "Closed" | "Cancelled"): EventRecord {
    const existing = this.getEvent(eventId);
    if (!existing) throw new Error(`Event not found: ${eventId}`);
    if (existing.status === "Cancelled") {
      throw new Error("Cancelled event cannot change state.");
    }
    const now = this.nowFn();
    this.appDb.db
      .prepare("UPDATE events SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, now, eventId);
    this.appDb.logAudit("organiser", `event.${status.toLowerCase()}`, "event", eventId, {});
    return this.getEvent(eventId)!;
  }

  getEvent(eventId: string): EventRecord | null {
    const row = this.appDb.db
      .prepare("SELECT * FROM events WHERE id = ?")
      .get(eventId) as EventRow | undefined;
    return row ? rowToEvent(row) : null;
  }

  listEvents(onlyPublished = false): EventRecord[] {
    const sql = onlyPublished
      ? "SELECT * FROM events WHERE status = 'Published' ORDER BY created_at DESC"
      : "SELECT * FROM events ORDER BY created_at DESC";
    const rows = this.appDb.db.prepare(sql).all() as unknown as EventRow[];
    return rows.map(rowToEvent);
  }

  // Release seats held by expired unpaid orders.
  releaseExpiredReservations(): number {
    const now = this.nowFn();
    let released = 0;

    this.appDb.db.exec("BEGIN IMMEDIATE");
    try {
      const expiredOrders = this.appDb.db
        .prepare(`
          SELECT id, event_id, quantity FROM orders
          WHERE status = 'Pending' AND inventory_reserved = 1 AND expires_at <= ?
        `)
        .all(now) as Array<{ id: string; event_id: string; quantity: number }>;

      for (const ord of expiredOrders) {
        const res = this.appDb.db
          .prepare(`
            UPDATE orders
            SET status = 'Expired', inventory_reserved = 0
            WHERE id = ? AND status = 'Pending' AND inventory_reserved = 1
          `)
          .run(ord.id);

        if (Number(res.changes) === 1) {
          this.appDb.db
            .prepare(`
              UPDATE events
              SET available_tickets = MIN(total_tickets, available_tickets + ?), updated_at = ?
              WHERE id = ?
            `)
            .run(ord.quantity, now, ord.event_id);

          this.appDb.db
            .prepare(`
              UPDATE payments
              SET status = 'Expired'
              WHERE order_kind = 'ticket' AND order_id = ? AND status = 'Pending'
            `)
            .run(ord.id);

          this.appDb.logAudit("system", "order.expired_release", "order", ord.id, {
            eventId: ord.event_id,
            releasedQuantity: ord.quantity,
          });
          released++;
        }
      }

      this.appDb.db.exec("COMMIT");
    } catch (err) {
      this.appDb.db.exec("ROLLBACK");
      throw err;
    }

    return released;
  }

  // Atomically reserve 1 seat on a Published event.
  reserveTicketAtomic(eventId: string, quantity = 1): boolean {
    if (quantity !== 1) {
      throw new Error("MVP supports reserving 1 ticket per order.");
    }
    const now = this.nowFn();
    const res = this.appDb.db
      .prepare(`
        UPDATE events
        SET available_tickets = available_tickets - ?, updated_at = ?
        WHERE id = ? AND status = 'Published' AND available_tickets >= ?
      `)
      .run(quantity, now, eventId, quantity);
    return Number(res.changes) === 1;
  }

  // Return 1 reserved seat on rollback.
  releaseTicketAtomic(eventId: string, quantity = 1): void {
    const now = this.nowFn();
    this.appDb.db
      .prepare(`
        UPDATE events
        SET available_tickets = MIN(total_tickets, available_tickets + ?), updated_at = ?
        WHERE id = ?
      `)
      .run(quantity, now, eventId);
  }
}
