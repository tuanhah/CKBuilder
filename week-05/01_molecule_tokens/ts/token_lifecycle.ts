import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/connector-react";

/**
 * Exercise 01 — Fungible Tokens (sUDT & xUDT Lifecycle + Conservation + Testnet Inspection)
 *
 * Clearly distinguishes:
 *  - Local deterministic validation (u128 LE encoding, issuance, transfer, split, merge,
 *    conservation check, capacity calculation).
 *  - Live CKB Testnet RPC verification (xUDT KnownScript deployment + live cell check).
 */

function encodeUdtAmount(amount: bigint): `0x${string}` {
  if (amount < 0n || amount > (1n << 128n) - 1n) {
    throw new Error("UDT amount out of u128 range");
  }
  return ccc.hexFrom(ccc.numLeToBytes(amount, 16)) as `0x${string}`;
}

function decodeUdtAmount(hexData: ccc.HexLike): bigint {
  const bytes = ccc.bytesFrom(hexData);
  if (bytes.length < 16) {
    throw new Error(`Invalid UDT data: expected >= 16 bytes, got ${bytes.length}`);
  }
  return ccc.numLeFromBytes(bytes.slice(0, 16));
}

function verifyConservation(params: {
  inputAmounts: bigint[];
  outputAmounts: bigint[];
  issuerSigned: boolean;
}): { ok: boolean; reason: string } {
  const sumIn = params.inputAmounts.reduce((a, b) => a + b, 0n);
  const sumOut = params.outputAmounts.reduce((a, b) => a + b, 0n);

  if (params.issuerSigned) {
    return {
      ok: true,
      reason: `Owner/Issuer mode: minting/burning allowed (in=${sumIn}, out=${sumOut})`,
    };
  }
  if (sumOut > sumIn) {
    return {
      ok: false,
      reason: `Conservation violated: output sum (${sumOut}) > input sum (${sumIn}) without issuer lock`,
    };
  }
  return {
    ok: true,
    reason: `Conservation satisfied: output sum (${sumOut}) <= input sum (${sumIn})`,
  };
}

async function main() {
  console.log("sUDT / xUDT lifecycle check");

  // 1. Live CKB Testnet xUDT KnownScript inspection
  const client = new ccc.ClientPublicTestnet();
  const xudtInfo = await client.getKnownScript(ccc.KnownScript.XUdt);
  const tip = await client.getTip();
  console.log(`[TESTNET RPC] Connected to CKB Testnet (Tip #${tip.toString()})`);
  console.log(`[TESTNET RPC] KnownScript.XUdt code_hash : ${xudtInfo.codeHash}`);
  console.log(`[TESTNET RPC] KnownScript.XUdt hash_type : ${xudtInfo.hashType}`);
  console.log(
    `[TESTNET RPC] KnownScript.XUdt cellDeps  : ${xudtInfo.cellDeps.length} dep(s) (${xudtInfo.cellDeps[0]?.cellDep.outPoint.txHash.slice(0, 18)}...)`
  );

  // Verify xUDT cellDep is live on Testnet
  const depOutPoint = xudtInfo.cellDeps[0].cellDep.outPoint;
  const liveDep = await client.getCellLive(depOutPoint, false);
  assert.ok(liveDep, "xUDT CellDep should be live on CKB Testnet");
  console.log(`[TESTNET RPC] xUDT CellDep status        : LIVE`);

  // 2. Construct deterministic locks for issuer, alice, bob
  const issuerLock = ccc.Script.from({
    codeHash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8",
    hashType: "type",
    args: "0x" + "01".repeat(20),
  });
  const aliceLock = ccc.Script.from({
    codeHash: issuerLock.codeHash,
    hashType: "type",
    args: "0x" + "02".repeat(20),
  });
  const bobLock = ccc.Script.from({
    codeHash: issuerLock.codeHash,
    hashType: "type",
    args: "0x" + "03".repeat(20),
  });

  // xUDT args = 32-byte owner lock_hash + 4-byte flags (0x00000000 = standard sUDT-compatible mode)
  const issuerLockHash = issuerLock.hash();
  const xudtArgs = ccc.hexFrom(ccc.bytesConcat(issuerLockHash, "0x00000000"));
  const xudtType = ccc.Script.from({
    codeHash: xudtInfo.codeHash,
    hashType: xudtInfo.hashType,
    args: xudtArgs,
  });

  // Calculate exact minimum occupied capacity for an xUDT cell (8B cap + 53B lock + 69B type + 16B u128 data = 146 CKB)
  const sampleOut = ccc.CellOutput.from({ lock: aliceLock, type: xudtType, capacity: 0n });
  const minXudtCapacity = sampleOut.occupiedSize + 16;
  console.log(
    `\n[LOCAL] xUDT Cell capacity: output=${sampleOut.occupiedSize}B + amount=16B => ${minXudtCapacity} CKB min`
  );

  // 3. Issuance (Owner Mode): mint 1,000 tokens to Alice
  const mintAmount = 1_000n;
  const mintData = encodeUdtAmount(mintAmount);
  assert.equal(decodeUdtAmount(mintData), mintAmount);
  const issueCheck = verifyConservation({
    inputAmounts: [],
    outputAmounts: [mintAmount],
    issuerSigned: true,
  });
  assert.equal(issueCheck.ok, true);
  console.log(`[PASS] Issuance (Owner Mode) : 0 -> 1,000 tokens | data=${mintData}`);

  // 4. Transfer + Split: Alice splits 1,000 -> 300 (Bob) + 700 (Alice)
  const splitCheck = verifyConservation({
    inputAmounts: [1_000n],
    outputAmounts: [300n, 700n],
    issuerSigned: false,
  });
  assert.equal(splitCheck.ok, true);
  console.log(`[PASS] Transfer & Split      : 1,000 -> 300 (Bob) + 700 (Alice) | ${splitCheck.reason}`);

  // 5. Merge: Alice merges two UDT cells (700 + 250 -> 950)
  const mergeCheck = verifyConservation({
    inputAmounts: [700n, 250n],
    outputAmounts: [950n],
    issuerSigned: false,
  });
  assert.equal(mergeCheck.ok, true);
  console.log(`[PASS] Merge                 : 700 + 250 -> 950 | ${mergeCheck.reason}`);

  // 6. Unauthorized Minting (Negative Test): non-issuer tries 1,000 -> 1,001
  const cheatCheck = verifyConservation({
    inputAmounts: [1_000n],
    outputAmounts: [1_001n],
    issuerSigned: false,
  });
  assert.equal(cheatCheck.ok, false);
  console.log(`[PASS] Unauthorized Minting  : REJECTED | ${cheatCheck.reason}`);

  // 7. Invalid amount encoding (< 16 bytes)
  assert.throws(() => decodeUdtAmount("0x01020304"), /expected >= 16 bytes/);
  console.log("[PASS] Invalid UDT Data      : REJECTED (< 16-byte u128 LE buffer)");

  // 8. Summary of sUDT vs xUDT differences
  console.log("\nsUDT vs xUDT:");
  console.log("  - sUDT args : 32-byte owner_lock_hash only (minimal fixed rules).");
  console.log("  - xUDT args : 32-byte owner_lock_hash + 4-byte flags + optional extension script hashes.");
  console.log("  - xUDT adds programmable extension scripts (owner/input/output validation) while staying");
  console.log("    100% backward-compatible with sUDT's 16-byte u128 LE amount format when flags = 0x00000000.");

  // Exit cleanly so HTTP keep-alive socket does not keep Node open
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
