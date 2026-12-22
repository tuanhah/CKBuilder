import { FiberRpcClient } from "../../shared/fiberRpcClient.js";
import { ckbToShannons, fromHexQuantity, shannonsToCkb, toHexQuantity } from "../../shared/shannons.js";

/**
 * Exercise 01 — Configure 3-Node Linear Topology: Alice <-> Bob <-> Charlie
 *
 * Uses Fiber v0.10.1 `pubkey` fields, prevents duplicate channels, and verifies
 * that Alice has NO direct channel to Charlie.
 *
 * Usage:
 *   pnpm run ex01:setup
 *   pnpm run ex01:setup -- --funding-ckb 500
 */

function parseFundingCkb(): bigint {
  const idx = process.argv.indexOf("--funding-ckb");
  if (idx !== -1 && process.argv[idx + 1]) {
    return ckbToShannons(process.argv[idx + 1]);
  }
  return ckbToShannons("500");
}

function extractP2pAddr(addresses: string[], fallbackPort: number): string {
  const tcp = addresses.find((a) => a.includes(`/tcp/${fallbackPort}/p2p/`));
  return tcp ?? addresses[0];
}

function assertPubkey(name: string, pubkey: string | undefined): string {
  if (!pubkey || pubkey.length < 10) {
    throw new Error(`Missing pubkey in node_info for ${name}`);
  }
  return pubkey;
}

async function main() {
  const alice = FiberRpcClient.forNode("alice");
  const bob = FiberRpcClient.forNode("bob");
  const charlie = FiberRpcClient.forNode("charlie");

  const [aliceInfo, bobInfo, charlieInfo] = await Promise.all([
    alice.nodeInfo(),
    bob.nodeInfo(),
    charlie.nodeInfo(),
  ]);

  const alicePk = assertPubkey("Alice", aliceInfo.pubkey);
  const bobPk = assertPubkey("Bob", bobInfo.pubkey);
  const charliePk = assertPubkey("Charlie", charlieInfo.pubkey);

  console.log("3-Node Fiber Topology Setup (Alice -> Bob -> Charlie)");
  console.log(`  Alice   : ${alicePk.slice(0, 18)}... (v${aliceInfo.version})`);
  console.log(`  Bob     : ${bobPk.slice(0, 18)}... (v${bobInfo.version})`);
  console.log(`  Charlie : ${charliePk.slice(0, 18)}... (v${charlieInfo.version})`);

  // 1. Connect Alice -> Bob and Bob -> Charlie (NEVER connect Alice directly to Charlie)
  const bobAddr = extractP2pAddr(bobInfo.addresses, 8238);
  const charlieAddr = extractP2pAddr(charlieInfo.addresses, 8248);

  await alice.connectPeer(bobAddr, true);
  await bob.connectPeer(charlieAddr, true);
  console.log("[OK] Peers connected: Alice <-> Bob and Bob <-> Charlie");

  // 2. Verify NO direct Alice <-> Charlie channel exists using actual pubkeys
  const aliceChans = (await alice.listChannels(false)).channels;
  const directAC = aliceChans.find((c) => c.pubkey === charliePk);
  if (directAC) {
    throw new Error(
      `Direct Alice <-> Charlie channel detected (${directAC.channel_id}). Close it before multi-hop testing.`
    );
  }
  console.log("[OK] Topology verified: NO direct Alice <-> Charlie channel");

  const fundingShannons = parseFundingCkb();
  const fundingHex = toHexQuantity(fundingShannons);

  // 3. Alice -> Bob channel (reuse if already exists; do NOT create duplicates)
  const chanAB = aliceChans.find((c) => c.pubkey === bobPk);
  if (chanAB) {
    console.log(
      `[EXISTS] Alice -> Bob  | id=${chanAB.channel_id.slice(0, 16)}... | state=${chanAB.state.state_name} | local=${shannonsToCkb(fromHexQuantity(chanAB.local_balance))} CKB`
    );
  } else {
    const opened = await alice.openChannel({
      pubkey: bobPk,
      funding_amount: fundingHex,
      public: true,
    });
    console.log(
      `[OPENED] Alice -> Bob  | temp_id=${opened.temporary_channel_id} | funding=${shannonsToCkb(fundingShannons)} CKB`
    );
  }

  // 4. Bob -> Charlie channel (reuse if already exists; do NOT create duplicates)
  const bobChans = (await bob.listChannels(false)).channels;
  const chanBC = bobChans.find((c) => c.pubkey === charliePk);
  if (chanBC) {
    console.log(
      `[EXISTS] Bob -> Charlie| id=${chanBC.channel_id.slice(0, 16)}... | state=${chanBC.state.state_name} | local=${shannonsToCkb(fromHexQuantity(chanBC.local_balance))} CKB`
    );
  } else {
    const opened = await bob.openChannel({
      pubkey: charliePk,
      funding_amount: fundingHex,
      public: true,
    });
    console.log(
      `[OPENED] Bob -> Charlie| temp_id=${opened.temporary_channel_id} | funding=${shannonsToCkb(fundingShannons)} CKB`
    );
  }
}

main().catch((err) => {
  console.error("Topology setup failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
