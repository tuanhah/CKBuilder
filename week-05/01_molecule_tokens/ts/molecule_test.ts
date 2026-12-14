import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ccc } from "@ckb-ccc/connector-react";
import {
  TICKET_STATE_BYTES,
  TICKET_STATUS_USED,
  TICKET_STATUS_VALID,
  decodeTicketState,
  encodeTicketState,
  ticketStatusLabel,
} from "./ticketCodec.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rustDir = path.resolve(__dirname, "..", "rust-molecule");

function main() {
  console.log("Molecule ticket codec test (Rust <-> TypeScript)");

  const sample = {
    sporeId: ("0x" + "11".repeat(32)) as `0x${string}`,
    organizerLockHash: ("0x" + "22".repeat(32)) as `0x${string}`,
    eventId: 20260501n,
    status: TICKET_STATUS_VALID,
  };

  // 1. TypeScript round-trip encoding/decoding
  const tsEncoded = encodeTicketState(sample);
  const tsDecoded = decodeTicketState(tsEncoded);
  assert.equal(ccc.bytesFrom(tsEncoded).length, TICKET_STATE_BYTES);
  assert.deepEqual(tsDecoded, sample);
  console.log(`[PASS] TS round-trip (Valid) : ${TICKET_STATE_BYTES} bytes | status=${ticketStatusLabel(tsDecoded.status)}`);

  const usedEncoded = encodeTicketState({ ...sample, status: TICKET_STATUS_USED });
  const usedDecoded = decodeTicketState(usedEncoded);
  assert.equal(usedDecoded.status, TICKET_STATUS_USED);
  console.log(`[PASS] TS round-trip (Used)  : ${TICKET_STATE_BYTES} bytes | status=${ticketStatusLabel(usedDecoded.status)}`);

  // 2. Malformed data rejection
  assert.throws(() => decodeTicketState("0x1234"), /expected 93 bytes/);
  const badStatus = ccc.bytesFrom(tsEncoded);
  badStatus[92] = 9;
  assert.throws(() => decodeTicketState(badStatus), /Invalid ticket status/);
  const badHeader = ccc.bytesFrom(tsEncoded);
  badHeader[0] = 0xff;
  assert.throws(() => decodeTicketState(badHeader));
  console.log("[PASS] Malformed data tests  : truncated, bad header, and invalid status rejected");

  // 3. Cross-language Rust <-> TypeScript byte-for-byte compatibility
  const rustOut = execSync("cargo test -- --nocapture", {
    cwd: rustDir,
    encoding: "utf8",
  });
  const match = rustOut.match(/RUST_VECTOR_HEX=(0x[0-9a-f]+)/);
  assert.ok(match, "Could not capture RUST_VECTOR_HEX from Rust unit tests");
  const rustHex = match[1];
  assert.equal(
    tsEncoded,
    rustHex,
    `Rust/TS Molecule mismatch!\nTS:   ${tsEncoded}\nRust: ${rustHex}`
  );
  console.log(`[PASS] Rust <-> TS match     : exact 93-byte Molecule output verified`);
  console.log(`       Hex: ${tsEncoded.slice(0, 42)}...${tsEncoded.slice(-16)}`);

  // 4. CKB Cell Data storage & occupied capacity demonstration
  const dummyLock = ccc.Script.from({
    codeHash: "0x" + "00".repeat(32),
    hashType: "type",
    args: "0x" + "aa".repeat(20),
  });
  const dummyType = ccc.Script.from({
    codeHash: "0x" + "33".repeat(32),
    hashType: "type",
    args: "0x" + "44".repeat(32),
  });
  const cellOutput = ccc.CellOutput.from({ lock: dummyLock, type: dummyType, capacity: 0n });
  const occupiedBytes = cellOutput.occupiedSize + TICKET_STATE_BYTES;
  console.log(
    `[PASS] CKB Cell Data layout  : cellOutput=${cellOutput.occupiedSize}B + TicketState=${TICKET_STATE_BYTES}B = ${occupiedBytes} CKB minimum capacity`
  );
}

main();
