import { randomUUID } from "node:crypto";
import type { CkbTicketVerifier, OnchainTicketVerification } from "../../../../packages/ckb/src/index.js";
import type { IssuanceJobRecord, TicketRecord } from "../../../../packages/shared/src/index.js";
import type { AppDatabase } from "../db.js";
import type { TicketOrderService } from "./ticketOrderService.js";

interface JobRow {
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

interface TicketRow {
  id: string;
  order_id: string;
  event_id: string;
  event_name?: string;
  event_location?: string;
  event_start_time?: string;
  numeric_event_id?: string;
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

function rowToJob(row: JobRow): IssuanceJobRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    eventId: row.event_id,
    attendeeWallet: row.attendee_wallet,
    issuerWallet: row.issuer_wallet,
    status: row.status,
    txHash: row.tx_hash,
    sporeId: row.spore_id,
    stateTypeId: row.state_type_id,
    attempts: row.attempts,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToTicket(row: TicketRow): TicketRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    eventId: row.event_id,
    eventName: row.event_name,
    eventLocation: row.event_location,
    eventStartTime: row.event_start_time,
    numericEventId: row.numeric_event_id,
    ownerWallet: row.owner_wallet,
    sporeId: row.spore_id,
    stateTypeId: row.state_type_id,
    mintTxHash: row.mint_tx_hash,
    issuanceStatus: row.issuance_status,
    onchainVerified: row.onchain_verified === 1,
    checkedIn: row.checked_in === 1,
    checkedInAt: row.checked_in_at,
    onchainCheckinTxHash: row.onchain_checkin_tx_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class IssuanceService {
  private readonly appDb: AppDatabase;
  private readonly orderService: TicketOrderService;
  private readonly verifier: CkbTicketVerifier;
  private readonly nowFn: () => number;

  constructor(params: {
    appDb: AppDatabase;
    orderService: TicketOrderService;
    verifier: CkbTicketVerifier;
    nowFn?: () => number;
  }) {
    this.appDb = params.appDb;
    this.orderService = params.orderService;
    this.verifier = params.verifier;
    this.nowFn = params.nowFn ?? (() => Date.now());
  }

  getJobByOrder(orderId: string): IssuanceJobRecord | null {
    const row = this.appDb.db
      .prepare("SELECT * FROM ticket_issuance_jobs WHERE order_id = ?")
      .get(orderId) as JobRow | undefined;
    return row ? rowToJob(row) : null;
  }

  getTicketById(ticketId: string): TicketRecord | null {
    const row = this.appDb.db
      .prepare(`
        SELECT t.*, e.name AS event_name, e.location AS event_location,
               e.start_time AS event_start_time, e.numeric_event_id AS numeric_event_id
        FROM tickets t
        JOIN events e ON e.id = t.event_id
        WHERE t.id = ?
      `)
      .get(ticketId) as TicketRow | undefined;
    return row ? rowToTicket(row) : null;
  }

  getTicketByOrder(orderId: string): TicketRecord | null {
    const row = this.appDb.db
      .prepare(`
        SELECT t.*, e.name AS event_name, e.location AS event_location,
               e.start_time AS event_start_time, e.numeric_event_id AS numeric_event_id
        FROM tickets t
        JOIN events e ON e.id = t.event_id
        WHERE t.order_id = ?
      `)
      .get(orderId) as TicketRow | undefined;
    return row ? rowToTicket(row) : null;
  }

  listTickets(filters?: { eventId?: string; ownerWallet?: string }): TicketRecord[] {
    let sql = `
      SELECT t.*, e.name AS event_name, e.location AS event_location,
             e.start_time AS event_start_time, e.numeric_event_id AS numeric_event_id
      FROM tickets t
      JOIN events e ON e.id = t.event_id
    `;
    const clauses: string[] = [];
    const args: string[] = [];
    if (filters?.eventId) {
      clauses.push("t.event_id = ?");
      args.push(filters.eventId);
    }
    if (filters?.ownerWallet) {
      clauses.push("t.owner_wallet = ?");
      args.push(filters.ownerWallet);
    }
    if (clauses.length > 0) {
      sql += ` WHERE ${clauses.join(" AND ")}`;
    }
    sql += " ORDER BY t.created_at DESC";

    const rows = this.appDb.db.prepare(sql).all(...args) as unknown as TicketRow[];
    return rows.map(rowToTicket);
  }

  // Prepare or return the issuance job for a Paid order.
  prepareIssuanceJob(orderId: string): {
    job: IssuanceJobRecord;
    numericEventId: string;
    eventName: string;
    canSubmitNewTx: boolean;
  } {
    const order = this.orderService.getOrder(orderId);
    if (!order) throw new Error(`Order not found: ${orderId}`);
    if (order.status !== "Paid") {
      throw new Error(
        `Cannot issue ticket for unpaid order ${orderId} (current status: ${order.status}).`
      );
    }

    const eventRow = this.appDb.db
      .prepare("SELECT numeric_event_id, name FROM events WHERE id = ?")
      .get(order.eventId) as { numeric_event_id: string; name: string };

    let job = this.getJobByOrder(orderId);
    if (!job) {
      const now = this.nowFn();
      const jobId = `JOB-${randomUUID().slice(0, 8).toUpperCase()}`;
      this.appDb.db
        .prepare(`
          INSERT INTO ticket_issuance_jobs (
            id, order_id, event_id, attendee_wallet, issuer_wallet,
            status, tx_hash, spore_id, state_type_id, attempts, last_error, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, 'AwaitingSignature', NULL, NULL, NULL, 0, NULL, ?, ?)
        `)
        .run(jobId, orderId, order.eventId, order.attendeeWallet, now, now);
      job = this.getJobByOrder(orderId)!;
    }

    // Block duplicate mint tx if one is already submitted or verified
    const canSubmitNewTx =
      job.status === "Queued" ||
      job.status === "AwaitingSignature" ||
      (job.status === "Failed" && !job.txHash);

    return {
      job,
      numericEventId: eventRow.numeric_event_id,
      eventName: eventRow.name,
      canSubmitNewTx,
    };
  }

  // Save submitted txHash right after broadcast so restarts can reconcile it.
  recordSubmittedIssuance(input: {
    orderId: string;
    issuerWallet: string;
    txHash: string;
    sporeId: string;
    stateTypeId: string;
  }): { job: IssuanceJobRecord; ticket: TicketRecord } {
    if (!/^0x[0-9a-fA-F]{64}$/.test(input.txHash)) {
      throw new Error("Invalid CKB transaction hash (expected 32-byte 0x hex).");
    }
    if (!/^0x[0-9a-fA-F]{64}$/.test(input.sporeId)) {
      throw new Error("Invalid Spore ID (expected 32-byte 0x hex).");
    }
    if (!/^0x[0-9a-fA-F]{64}$/.test(input.stateTypeId)) {
      throw new Error("Invalid ticket-state Type ID (expected 32-byte 0x hex).");
    }

    const prep = this.prepareIssuanceJob(input.orderId);
    if (prep.job.status === "Verified") {
      throw new Error(`Duplicate issuance blocked: order ${input.orderId} already has a verified ticket.`);
    }
    if (prep.job.txHash && prep.job.txHash !== input.txHash) {
      throw new Error(
        `Duplicate issuance blocked: order ${input.orderId} already recorded tx ${prep.job.txHash}. Reconcile it first.`
      );
    }

    const now = this.nowFn();
    this.appDb.db.exec("BEGIN IMMEDIATE");
    try {
      this.appDb.db
        .prepare(`
          UPDATE ticket_issuance_jobs
          SET issuer_wallet = ?, status = 'Submitted', tx_hash = ?, spore_id = ?,
              state_type_id = ?, attempts = attempts + 1, last_error = NULL, updated_at = ?
          WHERE order_id = ? AND status != 'Verified'
        `)
        .run(
          input.issuerWallet.trim(),
          input.txHash,
          input.sporeId,
          input.stateTypeId,
          now,
          input.orderId
        );

      const existingTicket = this.getTicketByOrder(input.orderId);
      if (!existingTicket) {
        const ticketId = `TKT-${randomUUID().slice(0, 8).toUpperCase()}`;
        this.appDb.db
          .prepare(`
            INSERT INTO tickets (
              id, order_id, event_id, owner_wallet, spore_id, state_type_id,
              mint_tx_hash, issuance_status, onchain_verified, checked_in,
              checked_in_at, onchain_checkin_tx_hash, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Submitted', 0, 0, NULL, NULL, ?, ?)
          `)
          .run(
            ticketId,
            input.orderId,
            prep.job.eventId,
            prep.job.attendeeWallet,
            input.sporeId,
            input.stateTypeId,
            input.txHash,
            now,
            now
          );
      } else {
        this.appDb.db
          .prepare(`
            UPDATE tickets
            SET spore_id = ?, state_type_id = ?, mint_tx_hash = ?,
                issuance_status = 'Submitted', updated_at = ?
            WHERE order_id = ? AND onchain_verified = 0
          `)
          .run(input.sporeId, input.stateTypeId, input.txHash, now, input.orderId);
      }

      this.appDb.logAudit("organiser", "ticket.issuance_submitted", "order", input.orderId, {
        txHash: input.txHash,
        sporeId: input.sporeId,
        stateTypeId: input.stateTypeId,
        issuerWallet: input.issuerWallet,
      });
      this.appDb.db.exec("COMMIT");
    } catch (err) {
      this.appDb.db.exec("ROLLBACK");
      throw err;
    }

    return {
      job: this.getJobByOrder(input.orderId)!,
      ticket: this.getTicketByOrder(input.orderId)!,
    };
  }

  // Verify tx commitment, live Spore Cell, owner match, and ticket-state Cell on CKB Testnet.
  async verifyIssuanceOnChain(orderId: string): Promise<{
    job: IssuanceJobRecord;
    ticket: TicketRecord;
    verification: OnchainTicketVerification;
  }> {
    const job = this.getJobByOrder(orderId);
    const ticket = this.getTicketByOrder(orderId);
    if (!job || !ticket || !job.txHash || !job.sporeId) {
      throw new Error(`No submitted issuance transaction found for order ${orderId}.`);
    }

    const verification = await this.verifier.verifyTicketIssuance({
      txHash: job.txHash,
      sporeId: job.sporeId,
      stateTypeId: job.stateTypeId,
      expectedOwnerWallet: job.attendeeWallet,
    });

    const now = this.nowFn();

    if (verification.txCommitted && verification.sporeLive && verification.ownerMatchesExpected) {
      this.appDb.db.exec("BEGIN IMMEDIATE");
      try {
        this.appDb.db
          .prepare(`
            UPDATE ticket_issuance_jobs
            SET status = 'Verified', last_error = NULL, updated_at = ?
            WHERE order_id = ?
          `)
          .run(now, orderId);

        this.appDb.db
          .prepare(`
            UPDATE tickets
            SET issuance_status = 'Verified', onchain_verified = 1, updated_at = ?
            WHERE order_id = ?
          `)
          .run(now, orderId);

        this.appDb.logAudit("system", "ticket.onchain_verified", "ticket", ticket.id, {
          txHash: job.txHash,
          sporeId: job.sporeId,
          ownerAddress: verification.ownerAddress,
          stateStatus: verification.stateStatus,
        });
        this.appDb.db.exec("COMMIT");
      } catch (err) {
        this.appDb.db.exec("ROLLBACK");
        throw err;
      }
    } else if (verification.txCommitted && verification.sporeLive && !verification.ownerMatchesExpected) {
      const errMsg = `Ownership mismatch: expected ${job.attendeeWallet}, live Spore owner is ${verification.ownerAddress ?? "unknown"}.`;
      this.appDb.db
        .prepare("UPDATE ticket_issuance_jobs SET status = 'Failed', last_error = ?, updated_at = ? WHERE order_id = ?")
        .run(errMsg, now, orderId);
      this.appDb.db
        .prepare("UPDATE tickets SET issuance_status = 'Failed', onchain_verified = 0, updated_at = ? WHERE order_id = ?")
        .run(now, orderId);
      throw new Error(errMsg);
    } else {
      const pendingMsg = `On-chain verification pending (txStatus=${verification.txStatus}, sporeLive=${verification.sporeLive}).`;
      this.appDb.db
        .prepare("UPDATE ticket_issuance_jobs SET last_error = ?, updated_at = ? WHERE order_id = ?")
        .run(pendingMsg, now, orderId);
    }

    return {
      job: this.getJobByOrder(orderId)!,
      ticket: this.getTicketByOrder(orderId)!,
      verification,
    };
  }

  async reconcileSubmittedJobs(): Promise<number> {
    const rows = this.appDb.db
      .prepare("SELECT order_id FROM ticket_issuance_jobs WHERE status = 'Submitted' AND tx_hash IS NOT NULL")
      .all() as Array<{ order_id: string }>;
    let verifiedCount = 0;
    for (const row of rows) {
      try {
        const res = await this.verifyIssuanceOnChain(row.order_id);
        if (res.job.status === "Verified") verifiedCount++;
      } catch {
        // Keep job record for manual inspection
      }
    }
    return verifiedCount;
  }
}
