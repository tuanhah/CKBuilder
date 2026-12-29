import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { CkbTicketVerifier } from "../../../../packages/ckb/src/index.js";
import type {
  CheckinChallengeRecord,
  CheckinQrPayload,
  CheckinRecord,
  TicketRecord,
} from "../../../../packages/shared/src/index.js";
import type { AppDatabase } from "../db.js";
import type { IssuanceService } from "./issuanceService.js";

interface ChallengeRow {
  id: string;
  ticket_id: string;
  event_id: string;
  spore_id: string;
  owner_wallet: string;
  nonce: string;
  action: "checkin";
  message: string;
  hmac: string;
  expires_at: number;
  consumed: number;
  created_at: number;
}

interface CheckinRow {
  id: string;
  ticket_id: string;
  event_id: string;
  challenge_id: string;
  verified_by: string;
  auth_method: "wallet_signature" | "challenge_hmac";
  mode: "offchain" | "onchain";
  onchain_tx_hash: string | null;
  checked_in_at: number;
}

function rowToChallenge(row: ChallengeRow): CheckinChallengeRecord {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    eventId: row.event_id,
    sporeId: row.spore_id,
    ownerWallet: row.owner_wallet,
    nonce: row.nonce,
    action: row.action,
    message: row.message,
    hmac: row.hmac,
    expiresAt: row.expires_at,
    consumed: row.consumed === 1,
    createdAt: row.created_at,
  };
}

function rowToCheckin(row: CheckinRow): CheckinRecord {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    eventId: row.event_id,
    challengeId: row.challenge_id,
    verifiedBy: row.verified_by,
    authMethod: row.auth_method,
    mode: row.mode,
    onchainTxHash: row.onchain_tx_hash,
    checkedInAt: row.checked_in_at,
  };
}

export class CheckinService {
  private readonly appDb: AppDatabase;
  private readonly issuanceService: IssuanceService;
  private readonly verifier: CkbTicketVerifier;
  private readonly hmacSecret: string;
  private readonly challengeTtlSeconds: number;
  private readonly nowFn: () => number;

  constructor(params: {
    appDb: AppDatabase;
    issuanceService: IssuanceService;
    verifier: CkbTicketVerifier;
    hmacSecret: string;
    challengeTtlSeconds?: number;
    nowFn?: () => number;
  }) {
    this.appDb = params.appDb;
    this.issuanceService = params.issuanceService;
    this.verifier = params.verifier;
    this.hmacSecret = params.hmacSecret;
    this.challengeTtlSeconds = params.challengeTtlSeconds ?? 120;
    this.nowFn = params.nowFn ?? (() => Date.now());
  }

  private computeHmac(fields: {
    challengeId: string;
    ticketId: string;
    eventId: string;
    sporeId: string;
    ownerWallet: string;
    nonce: string;
    expiresAt: number;
  }): string {
    const canonical = [
      "fiber-event-pass:checkin:v1",
      fields.challengeId,
      fields.ticketId,
      fields.eventId,
      fields.sporeId,
      fields.ownerWallet,
      fields.nonce,
      String(fields.expiresAt),
    ].join("|");
    return createHmac("sha256", this.hmacSecret).update(canonical).digest("hex");
  }

  // Issue a short-lived single-use check-in challenge bound to ticket and event.
  createChallenge(ticketId: string, requesterWallet?: string): {
    challenge: CheckinChallengeRecord;
    qrPayload: CheckinQrPayload;
  } {
    const ticket = this.issuanceService.getTicketById(ticketId);
    if (!ticket) throw new Error(`Ticket not found: ${ticketId}`);
    if (!ticket.onchainVerified || ticket.issuanceStatus !== "Verified" || !ticket.sporeId) {
      throw new Error("Ticket is not verified on-chain yet and cannot generate a check-in QR.");
    }
    if (ticket.checkedIn) {
      throw new Error(`Ticket ${ticketId} has already been checked in.`);
    }
    if (requesterWallet && requesterWallet.trim() !== ticket.ownerWallet) {
      throw new Error("Connected wallet does not match this ticket's verified owner.");
    }

    const now = this.nowFn();
    const challengeId = `CHG-${randomUUID().slice(0, 8).toUpperCase()}`;
    const nonce = randomBytes(16).toString("hex");
    const expiresAt = now + this.challengeTtlSeconds * 1000;
    const message = [
      "Fiber Event Pass Check-in Authorization",
      `action=checkin`,
      `event=${ticket.eventId}`,
      `ticket=${ticket.id}`,
      `spore=${ticket.sporeId}`,
      `owner=${ticket.ownerWallet}`,
      `nonce=${nonce}`,
      `expiresAt=${expiresAt}`,
    ].join("\n");

    const hmac = this.computeHmac({
      challengeId,
      ticketId: ticket.id,
      eventId: ticket.eventId,
      sporeId: ticket.sporeId,
      ownerWallet: ticket.ownerWallet,
      nonce,
      expiresAt,
    });

    this.appDb.db
      .prepare(`
        INSERT INTO checkin_challenges (
          id, ticket_id, event_id, spore_id, owner_wallet, nonce,
          action, message, hmac, expires_at, consumed, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'checkin', ?, ?, ?, 0, ?)
      `)
      .run(
        challengeId,
        ticket.id,
        ticket.eventId,
        ticket.sporeId,
        ticket.ownerWallet,
        nonce,
        message,
        hmac,
        expiresAt,
        now
      );

    const row = this.appDb.db
      .prepare("SELECT * FROM checkin_challenges WHERE id = ?")
      .get(challengeId) as unknown as ChallengeRow;
    const challenge = rowToChallenge(row);

    const qrPayload: CheckinQrPayload = {
      v: 1,
      challengeId,
      ticketId: ticket.id,
      eventId: ticket.eventId,
      sporeId: ticket.sporeId,
      ownerWallet: ticket.ownerWallet,
      nonce,
      action: "checkin",
      expiresAt,
      hmac,
    };

    return { challenge, qrPayload };
  }

  // Verify QR challenge payload and record an atomic off-chain SQLite check-in.
  async verifyAndCheckIn(params: {
    expectedEventId: string;
    rawPayload: string | CheckinQrPayload;
    requireWalletSignature?: boolean;
    verifiedBy?: string;
    skipLiveOnchainCheck?: boolean;
  }): Promise<{ checkin: CheckinRecord; ticket: TicketRecord }> {
    let payload: CheckinQrPayload;
    if (typeof params.rawPayload === "string") {
      const trimmed = params.rawPayload.trim();
      if (!trimmed.startsWith("{")) {
        throw new Error(
          "Rejected: static ticket ID or plain string is not accepted. Present a short-lived check-in QR challenge."
        );
      }
      try {
        payload = JSON.parse(trimmed) as CheckinQrPayload;
      } catch {
        throw new Error("Malformed check-in QR JSON payload.");
      }
    } else {
      payload = params.rawPayload;
    }

    if (
      !payload ||
      payload.v !== 1 ||
      payload.action !== "checkin" ||
      !payload.challengeId ||
      !payload.ticketId ||
      !payload.eventId ||
      !payload.nonce ||
      !payload.hmac
    ) {
      throw new Error("Invalid check-in QR payload structure.");
    }

    if (payload.eventId !== params.expectedEventId) {
      throw new Error(
        `Wrong event: ticket belongs to event ${payload.eventId}, scanner is checking in ${params.expectedEventId}.`
      );
    }

    const challengeRow = this.appDb.db
      .prepare("SELECT * FROM checkin_challenges WHERE id = ?")
      .get(payload.challengeId) as ChallengeRow | undefined;
    if (!challengeRow) {
      throw new Error("Unknown check-in challenge (invalid ticket or forged QR).");
    }

    if (
      challengeRow.ticket_id !== payload.ticketId ||
      challengeRow.event_id !== payload.eventId ||
      challengeRow.spore_id !== payload.sporeId ||
      challengeRow.nonce !== payload.nonce
    ) {
      throw new Error("Check-in QR payload does not match issued server challenge.");
    }

    const expectedHmac = this.computeHmac({
      challengeId: challengeRow.id,
      ticketId: challengeRow.ticket_id,
      eventId: challengeRow.event_id,
      sporeId: challengeRow.spore_id,
      ownerWallet: challengeRow.owner_wallet,
      nonce: challengeRow.nonce,
      expiresAt: challengeRow.expires_at,
    });
    const a = Buffer.from(expectedHmac, "hex");
    const b = Buffer.from(payload.hmac, "hex");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new Error("Invalid check-in challenge HMAC.");
    }

    const now = this.nowFn();
    if (now >= challengeRow.expires_at) {
      throw new Error("Check-in QR challenge has expired. Generate a fresh QR code.");
    }

    if (challengeRow.consumed === 1) {
      throw new Error("Replay rejected: check-in challenge has already been used.");
    }

    const ticket = this.issuanceService.getTicketById(challengeRow.ticket_id);
    if (!ticket) throw new Error(`Ticket not found: ${challengeRow.ticket_id}`);
    if (!ticket.onchainVerified || !ticket.sporeId || !ticket.mintTxHash) {
      throw new Error("Ticket is not verified on-chain.");
    }
    if (ticket.checkedIn) {
      throw new Error(`Duplicate check-in rejected: ticket ${ticket.id} is already checked in.`);
    }

    // Verify holder authorization
    let authMethod: "wallet_signature" | "challenge_hmac" = "challenge_hmac";
    if (payload.signature) {
      const okSig = await this.verifier.verifyHolderSignature({
        message: challengeRow.message,
        expectedOwnerWallet: ticket.ownerWallet,
        signature: payload.signature,
      });
      if (!okSig) {
        throw new Error("Invalid holder wallet signature for this ticket.");
      }
      authMethod = "wallet_signature";
    } else if (params.requireWalletSignature) {
      throw new Error("Holder wallet signature is required for check-in.");
    }

    // Optionally verify live on-chain Spore ownership before accepting check-in
    if (!params.skipLiveOnchainCheck) {
      const liveCheck = await this.verifier.verifyTicketIssuance({
        txHash: ticket.mintTxHash,
        sporeId: ticket.sporeId,
        stateTypeId: ticket.stateTypeId,
        expectedOwnerWallet: ticket.ownerWallet,
      });
      if (!liveCheck.sporeLive || !liveCheck.ownerMatchesExpected) {
        throw new Error(
          `On-chain ownership verification failed (sporeLive=${liveCheck.sporeLive}, owner=${liveCheck.ownerAddress ?? "unknown"}).`
        );
      }
      if (liveCheck.stateStatus === "Used") {
        throw new Error("Duplicate check-in rejected: on-chain ticket-state is already Used.");
      }
    }

    // Atomic SQLite check-in: blocks duplicate and concurrent check-ins
    const checkinId = `CHK-${randomUUID().slice(0, 8).toUpperCase()}`;
    const verifiedBy = params.verifiedBy || "demo-organiser";

    this.appDb.db.exec("BEGIN IMMEDIATE");
    try {
      const cRes = this.appDb.db
        .prepare("UPDATE checkin_challenges SET consumed = 1 WHERE id = ? AND consumed = 0")
        .run(challengeRow.id);
      if (Number(cRes.changes) !== 1) {
        throw new Error("Replay rejected: check-in challenge was already consumed.");
      }

      const tRes = this.appDb.db
        .prepare(`
          UPDATE tickets
          SET checked_in = 1, checked_in_at = ?, updated_at = ?
          WHERE id = ? AND checked_in = 0
        `)
        .run(now, now, ticket.id);
      if (Number(tRes.changes) !== 1) {
        throw new Error(`Duplicate check-in rejected: ticket ${ticket.id} is already checked in.`);
      }

      this.appDb.db
        .prepare(`
          INSERT INTO checkins (
            id, ticket_id, event_id, challenge_id, verified_by,
            auth_method, mode, onchain_tx_hash, checked_in_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'offchain', NULL, ?)
        `)
        .run(checkinId, ticket.id, ticket.eventId, challengeRow.id, verifiedBy, authMethod, now);

      this.appDb.logAudit("organiser", "ticket.checkin_offchain", "ticket", ticket.id, {
        eventId: ticket.eventId,
        challengeId: challengeRow.id,
        authMethod,
        mode: "offchain",
      });
      this.appDb.db.exec("COMMIT");
    } catch (err) {
      this.appDb.db.exec("ROLLBACK");
      throw err;
    }

    const checkinRow = this.appDb.db
      .prepare("SELECT * FROM checkins WHERE id = ?")
      .get(checkinId) as unknown as CheckinRow;

    return {
      checkin: rowToCheckin(checkinRow),
      ticket: this.issuanceService.getTicketById(ticket.id)!,
    };
  }

  // Record an optional on-chain ticket-state (Valid -> Used) check-in after Testnet verification.
  async recordOnchainCheckin(ticketId: string, txHash: string): Promise<TicketRecord> {
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      throw new Error("Invalid on-chain check-in tx hash.");
    }
    const ticket = this.issuanceService.getTicketById(ticketId);
    if (!ticket || !ticket.sporeId || !ticket.stateTypeId) {
      throw new Error("Ticket or bound ticket-state Cell not found.");
    }

    const verification = await this.verifier.verifyTicketIssuance({
      txHash,
      sporeId: ticket.sporeId,
      stateTypeId: ticket.stateTypeId,
      expectedOwnerWallet: ticket.ownerWallet,
    });
    if (!verification.txCommitted || verification.stateStatus !== "Used") {
      throw new Error(
        `On-chain check-in not yet verified as Used (txStatus=${verification.txStatus}, state=${verification.stateStatus}).`
      );
    }

    const now = this.nowFn();
    this.appDb.db.exec("BEGIN IMMEDIATE");
    try {
      this.appDb.db
        .prepare(`
          UPDATE tickets
          SET checked_in = 1, checked_in_at = COALESCE(checked_in_at, ?),
              onchain_checkin_tx_hash = ?, updated_at = ?
          WHERE id = ?
        `)
        .run(now, txHash, now, ticket.id);

      this.appDb.db
        .prepare(`
          UPDATE checkins
          SET mode = 'onchain', onchain_tx_hash = ?
          WHERE ticket_id = ?
        `)
        .run(txHash, ticket.id);

      this.appDb.logAudit("organiser", "ticket.checkin_onchain_verified", "ticket", ticket.id, {
        txHash,
      });
      this.appDb.db.exec("COMMIT");
    } catch (err) {
      this.appDb.db.exec("ROLLBACK");
      throw err;
    }

    return this.issuanceService.getTicketById(ticket.id)!;
  }

  listCheckins(eventId?: string): CheckinRecord[] {
    const rows = (
      eventId
        ? this.appDb.db
            .prepare("SELECT * FROM checkins WHERE event_id = ? ORDER BY checked_in_at DESC")
            .all(eventId)
        : this.appDb.db
            .prepare("SELECT * FROM checkins ORDER BY checked_in_at DESC")
            .all()
    ) as unknown as CheckinRow[];
    return rows.map(rowToCheckin);
  }
}
