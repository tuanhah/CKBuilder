import { FiberRpcClient } from "../../shared/fiberRpcClient.js";
import type { FiberNodeName } from "../../shared/fiberTypes.js";
import { fromHexQuantity, shannonsToCkb } from "../../shared/shannons.js";

/**
 * Exercise 03 — Inspect Channel Capacity, Outbound/Inbound Liquidity & Reserved Capacity
 */

async function main() {
  const names: FiberNodeName[] = ["alice", "bob", "charlie"];
  const clients = {
    alice: FiberRpcClient.forNode("alice"),
    bob: FiberRpcClient.forNode("bob"),
    charlie: FiberRpcClient.forNode("charlie"),
  };

  const infos = new Map<string, string>();
  for (const n of names) {
    const info = await clients[n].nodeInfo();
    infos.set(info.pubkey, n);
  }

  const graph = await clients.alice.graphChannels();
  const capacityByOutpoint = new Map<string, bigint>();
  for (const g of graph.channels) {
    capacityByOutpoint.set(g.channel_outpoint, fromHexQuantity(g.capacity));
  }

  console.log("Channel Liquidity & Capacity Snapshot (Alice / Bob / Charlie)\n");
  for (const n of names) {
    const { channels } = await clients[n].listChannels(false);
    console.log(`Node: ${n.toUpperCase()} (${channels.length} open channel(s))`);
    for (const ch of channels) {
      const peerLabel = infos.get(ch.pubkey) ?? ch.pubkey.slice(0, 14);
      const outbound = fromHexQuantity(ch.local_balance);
      const inbound = fromHexQuantity(ch.remote_balance);
      const inflightOut = fromHexQuantity(ch.offered_tlc_balance);
      const inflightIn = fromHexQuantity(ch.received_tlc_balance);
      const spendableTotal = outbound + inbound + inflightOut + inflightIn;
      const fundingCap = ch.channel_outpoint
        ? capacityByOutpoint.get(ch.channel_outpoint)
        : undefined;
      const reserved =
        fundingCap !== undefined && fundingCap >= spendableTotal
          ? fundingCap - spendableTotal
          : undefined;

      console.log(`  Peer: ${peerLabel} | State: ${ch.state.state_name} | Channel: ${ch.channel_id.slice(0, 18)}...`);
      console.log(
        `    Outbound (local_balance)  : ${shannonsToCkb(outbound)} CKB (${outbound.toString()} shannons)`
      );
      console.log(
        `    Inbound  (remote_balance) : ${shannonsToCkb(inbound)} CKB (${inbound.toString()} shannons)`
      );
      if (fundingCap !== undefined && reserved !== undefined) {
        console.log(
          `    Funding Capacity          : ${shannonsToCkb(fundingCap)} CKB | Reserved: ${shannonsToCkb(reserved)} CKB`
        );
      }
      if (ch.tlc_fee_proportional_millionths) {
        const rate = fromHexQuantity(ch.tlc_fee_proportional_millionths);
        console.log(`    Forwarding fee rate       : ${rate.toString()} / 1,000,000`);
      }
    }
  }

  console.log("\nCapacity & Fee Concepts:");
  console.log("  - Funding capacity  : Total CKB locked in the 2-of-2 on-chain funding Cell.");
  console.log("  - Reserved capacity : Portion locked for channel reserve & commitment/shutdown tx overhead.");
  console.log("  - Spendable balance : local_balance (outbound) and remote_balance (inbound) usable off-chain.");
  console.log("  - Routing fees      : Off-chain proportional fee kept by intermediate routers (e.g. Bob).");
  console.log("  - On-chain tx fees  : Paid to CKB miners only when opening or closing channels on Layer 1.");
}

main().catch((err) => {
  console.error("Liquidity inspection failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
