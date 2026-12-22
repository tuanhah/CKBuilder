import { randomBytes } from "node:crypto";
import { FiberRpcClient } from "../../shared/fiberRpcClient.js";
import { extractPaymentHash } from "../../shared/fiberTypes.js";
import { ckbToShannons, fromHexQuantity, shannonsToCkb, toHexQuantity } from "../../shared/shannons.js";

/**
 * Exercise 01 — Multi-hop Payment Demonstration (Alice -> Bob -> Charlie)
 *
 * Verifies topology using actual node pubkeys (no direct Alice <-> Charlie channel),
 * confirms both hops are ChannelReady, executes a real multi-hop payment, and prints
 * a compact summary of route hops, routing fee, invoice status, and balances.
 */

function assertPubkey(name: string, pubkey: string | undefined): string {
  if (!pubkey || pubkey.length < 10) {
    throw new Error(`Missing pubkey in node_info for ${name}`);
  }
  return pubkey;
}

async function snapshotChannels(
  alice: FiberRpcClient,
  bob: FiberRpcClient,
  charlie: FiberRpcClient
) {
  const [a, b, c] = await Promise.all([
    alice.listChannels(false),
    bob.listChannels(false),
    charlie.listChannels(false),
  ]);
  return { alice: a.channels, bob: b.channels, charlie: c.channels };
}

async function pollPayment(client: FiberRpcClient, paymentHash: string, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const p = await client.getPayment(paymentHash);
    if (p.status === "Success" || p.status === "Failed") return p;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  return client.getPayment(paymentHash);
}

async function main() {
  const amountCkb = process.argv[2] || "10";
  const amountShannons = ckbToShannons(amountCkb);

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

  const before = await snapshotChannels(alice, bob, charlie);
  if (before.alice.some((ch) => ch.pubkey === charliePk)) {
    throw new Error("Alice has a direct channel to Charlie; topology is not multi-hop.");
  }

  const abBefore = before.alice.find((ch) => ch.pubkey === bobPk);
  const bcBefore = before.bob.find((ch) => ch.pubkey === charliePk);
  if (!abBefore || !bcBefore) {
    throw new Error("Required Alice->Bob and Bob->Charlie channels are not open.");
  }
  if (abBefore.state.state_name !== "ChannelReady" || bcBefore.state.state_name !== "ChannelReady") {
    throw new Error(
      `Channels are not ready yet: A->B=${abBefore.state.state_name}, B->C=${bcBefore.state.state_name}`
    );
  }

  const graph = await alice.graphChannels();
  console.log("Multi-hop Payment: Alice -> Bob -> Charlie");
  console.log(`[TOPOLOGY] Direct A<->C channel: NONE | Graph channels visible: ${graph.channels.length}`);
  console.log(
    `[BEFORE]   A->B: Alice=${shannonsToCkb(fromHexQuantity(abBefore.local_balance))} / Bob=${shannonsToCkb(fromHexQuantity(abBefore.remote_balance))} CKB | B->C: Bob=${shannonsToCkb(fromHexQuantity(bcBefore.local_balance))} / Charlie=${shannonsToCkb(fromHexQuantity(bcBefore.remote_balance))} CKB`
  );

  // 1. Charlie creates Testnet invoice
  const invRes = await charlie.newInvoice({
    amount: toHexQuantity(amountShannons),
    currency: "Fibt",
    payment_preimage: `0x${randomBytes(32).toString("hex")}`,
    description: `Week06 multi-hop ${amountCkb} CKB`,
    expiry: toHexQuantity(3600),
  });
  const paymentHash = extractPaymentHash(invRes.invoice);

  // 2. Alice pays Charlie through Bob
  const initialPay = await alice.sendPayment({ invoice: invRes.invoice_address });
  const finalPay = await pollPayment(alice, paymentHash);
  const finalInv = await charlie.getInvoice(paymentHash);

  const feeShannons = fromHexQuantity(finalPay.fee);
  console.log(`[INVOICE]  amount=${amountCkb} CKB | hash=${paymentHash.slice(0, 18)}... | status=${finalInv.status}`);
  console.log(
    `[PAYMENT]  initial=${initialPay.status} -> final=${finalPay.status} | fee=${feeShannons.toString()} shannons (${shannonsToCkb(feeShannons)} CKB)`
  );

  if (finalPay.router?.nodes?.length) {
    const hopLabels = finalPay.router.nodes.map((hop) => {
      if (hop.pubkey === alicePk) return "Alice";
      if (hop.pubkey === bobPk) return "Bob";
      if (hop.pubkey === charliePk) return "Charlie";
      return hop.pubkey.slice(0, 10);
    });
    console.log(`[ROUTE]    Alice -> ${hopLabels.join(" -> ")}`);
  }

  if (finalPay.status !== "Success") {
    throw new Error(`Multi-hop payment failed: ${finalPay.failed_error ?? finalPay.status}`);
  }

  const after = await snapshotChannels(alice, bob, charlie);
  const abAfter = after.alice.find((ch) => ch.pubkey === bobPk)!;
  const bcAfter = after.bob.find((ch) => ch.pubkey === charliePk)!;

  console.log(
    `[AFTER]    A->B: Alice=${shannonsToCkb(fromHexQuantity(abAfter.local_balance))} / Bob=${shannonsToCkb(fromHexQuantity(abAfter.remote_balance))} CKB | B->C: Bob=${shannonsToCkb(fromHexQuantity(bcAfter.local_balance))} / Charlie=${shannonsToCkb(fromHexQuantity(bcAfter.remote_balance))} CKB`
  );
  console.log("[PASS]     Genuine multi-hop payment verified via Bob.");
}

main().catch((err) => {
  console.error("Multi-hop demo failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
