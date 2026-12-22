import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { FiberRpcClient } from "../../shared/fiberRpcClient.js";
import { extractPaymentHash } from "../../shared/fiberTypes.js";
import { ckbToShannons, fromHexQuantity, shannonsToCkb, toHexQuantity } from "../../shared/shannons.js";

/**
 * Exercise 03 — Channel Liquidity & Routing Fee Experiment
 *
 * 1. Forward payment: Alice -> Bob -> Charlie (10 CKB)
 * 2. Reverse payment: Charlie -> Bob -> Alice (3 CKB)
 * 3. Insufficient route liquidity test: Alice -> Charlie (10,000 CKB) -> must fail
 *    and leave all channel balances completely unchanged.
 */

async function pollPayment(client: FiberRpcClient, paymentHash: string, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const p = await client.getPayment(paymentHash);
    if (p.status === "Success" || p.status === "Failed") return p;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  return client.getPayment(paymentHash);
}

async function readBalances(
  alice: FiberRpcClient,
  bob: FiberRpcClient,
  bobPubkey: string,
  charliePubkey: string
) {
  const [aChans, bChans] = await Promise.all([alice.listChannels(false), bob.listChannels(false)]);
  const ab = aChans.channels.find((c) => c.pubkey === bobPubkey);
  const bc = bChans.channels.find((c) => c.pubkey === charliePubkey);
  if (!ab || !bc) {
    throw new Error("Both Alice->Bob and Bob->Charlie channels must be open.");
  }
  return {
    aliceOut: fromHexQuantity(ab.local_balance),
    bobInFromAlice: fromHexQuantity(ab.remote_balance),
    bobOutToCharlie: fromHexQuantity(bc.local_balance),
    charlieInFromBob: fromHexQuantity(bc.remote_balance),
  };
}

function printRow(label: string, b: Awaited<ReturnType<typeof readBalances>>) {
  console.log(
    `${label.padEnd(20)} | A->B (${shannonsToCkb(b.aliceOut)} / ${shannonsToCkb(b.bobInFromAlice)}) | B->C (${shannonsToCkb(b.bobOutToCharlie)} / ${shannonsToCkb(b.charlieInFromBob)})`
  );
}

async function main() {
  const alice = FiberRpcClient.forNode("alice");
  const bob = FiberRpcClient.forNode("bob");
  const charlie = FiberRpcClient.forNode("charlie");

  const [bobInfo, charlieInfo] = await Promise.all([bob.nodeInfo(), charlie.nodeInfo()]);

  console.log("Channel Liquidity & Routing Fee Experiment (All values in CKB: local / remote)\n");
  const b0 = await readBalances(alice, bob, bobInfo.pubkey, charlieInfo.pubkey);
  printRow("Initial", b0);

  // 1. Forward payment: Alice -> Bob -> Charlie (10 CKB)
  const fwdAmount = ckbToShannons("10");
  const invFwd = await charlie.newInvoice({
    amount: toHexQuantity(fwdAmount),
    currency: "Fibt",
    payment_preimage: `0x${randomBytes(32).toString("hex")}`,
    description: "Ex03 forward 10 CKB",
    expiry: toHexQuantity(3600),
  });
  await alice.sendPayment({ invoice: invFwd.invoice_address });
  const payFwd = await pollPayment(alice, extractPaymentHash(invFwd.invoice));
  assert.equal(payFwd.status, "Success", `Forward payment failed: ${payFwd.failed_error}`);
  const fwdFee = fromHexQuantity(payFwd.fee);
  const b1 = await readBalances(alice, bob, bobInfo.pubkey, charlieInfo.pubkey);
  printRow("After +10 A->C", b1);
  console.log(`  Forward fee: ${fwdFee.toString()} shannons (${shannonsToCkb(fwdFee)} CKB)`);

  // Verify exact conservation with routing fee
  assert.equal(b0.aliceOut - b1.aliceOut, fwdAmount + fwdFee, "Alice outflow must equal amount + fee");
  assert.equal(b1.charlieInFromBob - b0.charlieInFromBob, fwdAmount, "Charlie inflow must equal exact amount");

  // 2. Reverse payment: Charlie -> Bob -> Alice (3 CKB)
  const revAmount = ckbToShannons("3");
  const invRev = await alice.newInvoice({
    amount: toHexQuantity(revAmount),
    currency: "Fibt",
    payment_preimage: `0x${randomBytes(32).toString("hex")}`,
    description: "Ex03 reverse 3 CKB",
    expiry: toHexQuantity(3600),
  });
  await charlie.sendPayment({ invoice: invRev.invoice_address });
  const payRev = await pollPayment(charlie, extractPaymentHash(invRev.invoice));
  assert.equal(payRev.status, "Success", `Reverse payment failed: ${payRev.failed_error}`);
  const revFee = fromHexQuantity(payRev.fee);
  const b2 = await readBalances(alice, bob, bobInfo.pubkey, charlieInfo.pubkey);
  printRow("After +3 C->A", b2);
  console.log(`  Reverse fee: ${revFee.toString()} shannons (${shannonsToCkb(revFee)} CKB)`);

  // 3. Insufficient route liquidity negative test (10,000 CKB)
  const hugeAmount = ckbToShannons("10000");
  const invHuge = await charlie.newInvoice({
    amount: toHexQuantity(hugeAmount),
    currency: "Fibt",
    payment_preimage: `0x${randomBytes(32).toString("hex")}`,
    description: "Ex03 excessive 10000 CKB",
    expiry: toHexQuantity(3600),
  });
  let rejectedReason = "";
  try {
    const res = await alice.sendPayment({ invoice: invHuge.invoice_address });
    const polled = await pollPayment(alice, extractPaymentHash(invHuge.invoice), 10_000);
    assert.equal(polled.status, "Failed", "Excessive payment must fail");
    rejectedReason = polled.failed_error ?? `status=${res.status}`;
  } catch (err) {
    rejectedReason = err instanceof Error ? err.message : String(err);
  }

  const b3 = await readBalances(alice, bob, bobInfo.pubkey, charlieInfo.pubkey);
  printRow("After 10k FAIL", b3);
  assert.deepEqual(b3, b2, "Failed payment MUST NOT change any channel balance");
  console.log(`\n[PASS] Insufficient liquidity rejected (${rejectedReason})`);
  console.log("[PASS] All channel balances verified unchanged after failed payment.");
}

main().catch((err) => {
  console.error("Liquidity experiment failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
