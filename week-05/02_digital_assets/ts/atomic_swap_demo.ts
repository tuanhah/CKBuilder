import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/connector-react";

/**
 * Exercise 02 — Non-custodial Atomic Swap Demonstration (Spore Ticket <-> CKB)
 *
 * Constructs an unsigned CKB transaction where:
 *   - Input 0 (Seller): Spore Ticket Cell (locked by Seller)
 *   - Input 1 (Buyer) : CKB Payment Cell  (locked by Buyer)
 *   - Output 0 (Buyer): Spore Ticket Cell (same Spore Type Script & data, lock -> Buyer)
 *   - Output 1 (Seller): CKB Payment Cell (price paid to Seller)
 *   - Output 2 (Buyer): CKB Change Cell
 *
 * Because CKB validates all inputs and outputs atomically in one transaction:
 *   1. Either Buyer receives the Spore AND Seller receives the CKB, or neither happens.
 *   2. Neither party exposes a private key (non-custodial multi-party signing).
 *   3. Standard Spore Type Script and data remain untouched and 100% protocol-compatible.
 */

async function main() {
  console.log("Atomic swap unsigned tx (Spore <-> CKB)");

  const client = new ccc.ClientPublicTestnet();
  const sporeInfo = ccc.spore.getSporeScriptInfo(client);

  const secpCodeHash = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8";
  const sellerLock = ccc.Script.from({
    codeHash: secpCodeHash,
    hashType: "type",
    args: "0x" + "aa".repeat(20),
  });
  const buyerLock = ccc.Script.from({
    codeHash: secpCodeHash,
    hashType: "type",
    args: "0x" + "bb".repeat(20),
  });

  const sporeId = ("0x" + "55".repeat(32)) as `0x${string}`;
  const sporeType = ccc.Script.from({
    codeHash: sporeInfo.codeHash,
    hashType: sporeInfo.hashType,
    args: sporeId,
  });

  // Pack standard SporeData Molecule table: { contentType, content, clusterId }
  const SporeDataCodec = ccc.mol.table({
    contentType: ccc.mol.Bytes,
    content: ccc.mol.Bytes,
    clusterId: ccc.mol.BytesOpt,
  });
  const ticketJson = JSON.stringify({
    name: "CKBuilder Event Ticket #001",
    eventId: 20260501,
    seat: "A-12",
  });
  const sporeDataBytes = SporeDataCodec.encode({
    contentType: ccc.bytesFrom("application/json", "utf8"),
    content: ccc.bytesFrom(ticketJson, "utf8"),
    clusterId: undefined,
  });

  const sporeCellCap = ccc.fixedPointFrom(
    ccc.CellOutput.from({ lock: sellerLock, type: sporeType, capacity: 0n }).occupiedSize +
      sporeDataBytes.length
  );
  const swapPriceCkb = ccc.fixedPointFrom("250");
  const buyerInputCap = ccc.fixedPointFrom("400");
  const txFee = ccc.fixedPointFrom("0.001");
  const buyerChangeCap = buyerInputCap - swapPriceCkb - txFee;

  // Build unsigned atomic swap transaction
  const tx = ccc.Transaction.from({
    inputs: [
      {
        // Input 0: Seller's live Spore Ticket Cell
        previousOutput: { txHash: "0x" + "10".repeat(32), index: 0 },
      },
      {
        // Input 1: Buyer's live CKB funding Cell
        previousOutput: { txHash: "0x" + "20".repeat(32), index: 0 },
      },
    ],
    outputs: [
      {
        // Output 0: Spore transferred to Buyer (immutable Spore Type Script + data)
        lock: buyerLock,
        type: sporeType,
        capacity: sporeCellCap,
      },
      {
        // Output 1: CKB payment to Seller
        lock: sellerLock,
        capacity: swapPriceCkb,
      },
      {
        // Output 2: CKB change returned to Buyer
        lock: buyerLock,
        capacity: buyerChangeCap,
      },
    ],
    outputsData: [ccc.hexFrom(sporeDataBytes), "0x", "0x"],
  });

  await tx.addCellDepInfos(client, sporeInfo.cellDeps);

  // Verify structural invariants of the unsigned atomic swap
  const totalIn = sporeCellCap + buyerInputCap;
  const totalOut = sporeCellCap + swapPriceCkb + buyerChangeCap;
  assert.equal(totalIn - totalOut, txFee, "Fee accounting must balance exactly");
  assert.equal(tx.outputs[0].lock.hash(), buyerLock.hash(), "Spore must transfer to Buyer");
  assert.equal(tx.outputs[1].lock.hash(), sellerLock.hash(), "Payment must go to Seller");
  assert.equal(tx.outputs[0].type?.hash(), sporeType.hash(), "Spore Type Script must stay intact");

  const txHash = tx.hash();
  console.log(`[PASS] Unsigned Atomic Swap Tx built`);
  console.log(`       Tx Hash (unsigned) : ${txHash}`);
  console.log(`       Inputs             : 2 (Input[0]=Seller Spore, Input[1]=Buyer 400 CKB)`);
  console.log(
    `       Outputs            : 3 (Buyer Spore ${ccc.fixedPointToString(sporeCellCap)} CKB, Seller +250 CKB, Buyer change ${ccc.fixedPointToString(buyerChangeCap)} CKB)`
  );
  console.log(`       Fee                : ${ccc.fixedPointToString(txFee)} CKB`);
  console.log(`       CellDeps           : ${tx.cellDeps.length} (official Spore v2 Testnet dep)`);
  console.log("\nSigning flow (non-custodial):");
  console.log("  1. Seller signs Witness[0] (unlocks Seller's Spore lock group).");
  console.log("  2. Buyer signs Witness[1] (unlocks Buyer's CKB lock group) and broadcasts.");
  console.log("Limitation:");
  console.log("  Interactive two-party signing requires both parties to sign the same tx hash.");
  console.log("  Asynchronous orderbooks (e.g. CKB DEX SDK) use a dedicated Order Lock Script.");

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
