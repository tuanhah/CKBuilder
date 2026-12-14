import { ccc } from "@ckb-ccc/connector-react";

export const TICKET_STATUS_VALID = 0;
export const TICKET_STATUS_USED = 1;
export const TICKET_STATE_BYTES = 93;

export interface TicketStateData {
  sporeId: `0x${string}`;
  organizerLockHash: `0x${string}`;
  eventId: bigint;
  status: number;
}

/**
 * Official CCC Molecule table codec matching `01_molecule_tokens/schema/ticket.mol`.
 */
export const TicketStateCodec = ccc.mol.table({
  sporeId: ccc.mol.Byte32,
  organizerLockHash: ccc.mol.Byte32,
  eventId: ccc.mol.Uint64,
  status: ccc.mol.Uint8,
});

export function encodeTicketState(data: TicketStateData): `0x${string}` {
  if (data.status !== TICKET_STATUS_VALID && data.status !== TICKET_STATUS_USED) {
    throw new Error(`Invalid ticket status: ${data.status} (expected 0=Valid or 1=Used)`);
  }
  const bytes = TicketStateCodec.encode({
    sporeId: data.sporeId,
    organizerLockHash: data.organizerLockHash,
    eventId: data.eventId,
    status: data.status,
  });
  return ccc.hexFrom(bytes) as `0x${string}`;
}

export function decodeTicketState(hexOrBytes: ccc.BytesLike): TicketStateData {
  const bytes = ccc.bytesFrom(hexOrBytes);
  if (bytes.length !== TICKET_STATE_BYTES) {
    throw new Error(
      `Malformed TicketState: expected ${TICKET_STATE_BYTES} bytes, got ${bytes.length}`
    );
  }
  const decoded = TicketStateCodec.decode(bytes);
  const status = Number(decoded.status);
  if (status !== TICKET_STATUS_VALID && status !== TICKET_STATUS_USED) {
    throw new Error(`Invalid ticket status byte: ${status}`);
  }
  return {
    sporeId: ccc.hexFrom(decoded.sporeId) as `0x${string}`,
    organizerLockHash: ccc.hexFrom(decoded.organizerLockHash) as `0x${string}`,
    eventId: BigInt(decoded.eventId),
    status,
  };
}

export function ticketStatusLabel(status: number): "Valid" | "Used" | "Unknown" {
  if (status === TICKET_STATUS_VALID) return "Valid";
  if (status === TICKET_STATUS_USED) return "Used";
  return "Unknown";
}
