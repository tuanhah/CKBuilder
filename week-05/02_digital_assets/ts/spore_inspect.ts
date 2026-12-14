import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/connector-react";

/**
 * Exercise 02 — Spore Protocol & DOB On-chain Inspection + Ownership Verification
 *
 * Usage:
 *   pnpm run ex02:spore
 *   pnpm run ex02:spore -- <sporeId> [expectedOwnerAddress]
 */

async function main() {
  console.log("Spore / DOB on-chain inspection (CKB Testnet)");

  const client = new ccc.ClientPublicTestnet();
  const tip = await client.getTip();
  console.log(`[TESTNET RPC] Connected (Tip #${tip.toString()})`);

  // 1. Inspect official Spore v2 script deployment on CKB Testnet
  const sporeInfo = ccc.spore.getSporeScriptInfo(client);
  console.log(`[SPORE INFO]  code_hash : ${sporeInfo.codeHash}`);
  console.log(`[SPORE INFO]  hash_type : ${sporeInfo.hashType}`);

  const primaryDep = sporeInfo.cellDeps[0]?.cellDep;
  assert.ok(primaryDep, "Spore CellDep should be defined");
  const liveDep = await client.getCellLive(primaryDep.outPoint, false);
  assert.ok(liveDep, "Spore CellDep must be live on Testnet");
  console.log(
    `[SPORE INFO]  CellDep   : ${primaryDep.outPoint.txHash.slice(0, 18)}...:${ccc.numToHex(primaryDep.outPoint.index)} (LIVE)`
  );

  const argSporeId = process.argv[2]?.trim();
  const expectedOwner = process.argv[3]?.trim();

  if (argSporeId) {
    // 2A. Exact Spore lookup & ownership verification by Spore ID
    const found = await ccc.spore.findSpore(client, argSporeId);
    if (!found) {
      console.error(`[FAIL] Spore ${argSporeId} not found live on CKB Testnet.`);
      process.exit(1);
    }

    const ownerAddr = ccc.Address.fromScript(found.cell.cellOutput.lock, client).toString();
    const contentText = Buffer.from(ccc.bytesFrom(found.sporeData.content)).toString("utf8");

    console.log("\nSpore Ticket:");
    console.log(`Spore ID     : ${found.cell.cellOutput.type?.args}`);
    console.log(`OutPoint     : ${found.cell.outPoint.txHash}:${ccc.numToHex(found.cell.outPoint.index)}`);
    console.log(`Owner        : ${ownerAddr}`);
    console.log(`Capacity     : ${ccc.fixedPointToString(found.cell.cellOutput.capacity)} CKB`);
    console.log(`Content-Type : ${found.sporeData.contentType}`);
    console.log(`Cluster ID   : ${found.sporeData.clusterId ?? "(none)"}`);
    console.log(`Content      : ${contentText.slice(0, 160)}`);

    if (expectedOwner) {
      const matches = ownerAddr === expectedOwner;
      console.log(
        `\n[OWNERSHIP CHECK] Expected=${expectedOwner.slice(0, 18)}... | Match=${matches ? "PASS" : "FAIL"}`
      );
      if (!matches) process.exit(1);
    }
  } else {
    // 2B. Inspect live Spore Cells directly from CKB Testnet Indexer
    const res = await client.findCellsPaged(
      {
        script: {
          codeHash: sporeInfo.codeHash,
          hashType: sporeInfo.hashType,
          args: "0x",
        },
        scriptType: "type",
        scriptSearchMode: "prefix",
      },
      "desc",
      3
    );

    console.log(`\n[TESTNET RPC] Sample live Spore Cells found: ${res.cells.length}`);
    for (const cell of res.cells) {
      const sporeId = cell.cellOutput.type?.args ?? "0x";
      const ownerAddr = ccc.Address.fromScript(cell.cellOutput.lock, client).toString();
      const found = await ccc.spore.findSpore(client, sporeId);
      const contentType = found?.sporeData.contentType ?? "unknown";
      console.log(
        `  - Spore ${sporeId.slice(0, 18)}... | owner=${ownerAddr.slice(0, 18)}... | cap=${ccc.fixedPointToString(cell.cellOutput.capacity)} CKB | type=${contentType}`
      );
    }
    console.log(
      "\nTip: Pass a specific Spore ID to verify ownership after minting or transferring:"
    );
    console.log("  pnpm run ex02:spore -- <sporeId> <expectedOwnerCktAddress>");
  }

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
