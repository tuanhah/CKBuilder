import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/connector-react";

/**
 * Exercise 03 — SSRI (Script-Sourced Rich Information) Demonstration
 *
 * Uses official `@ckb-ccc/ssri` interfaces (`ccc.ssri.getMethodPath`,
 * `ccc.ssri.Trait`, `ccc.ssri.ExecutorJsonRpc`).
 *
 * If `SSRI_SERVER_URL` is set in the environment, queries live SSRI methods
 * against a running ckb-ssri-server; otherwise verifies method path derivation
 * and documents the SSRI server requirement clearly.
 */

const STANDARD_SSRI_METHODS = [
  "SSRI.version",
  "SSRI.get_methods",
  "SSRI.has_methods",
  "UDT.name",
  "UDT.symbol",
  "UDT.decimals",
  "UDT.icon",
];

async function main() {
  console.log("SSRI method paths & trait check");

  // 1. Official SSRI method path derivation: first 8 bytes of ckb_hash(utf8(method))
  console.log("\n[LOCAL] Official SSRI Method Paths (@ckb-ccc/ssri):");
  const methodPaths: Record<string, `0x${string}`> = {};
  for (const name of STANDARD_SSRI_METHODS) {
    const path = ccc.ssri.getMethodPath(name);
    const manual = ccc.hashCkb(ccc.bytesFrom(name, "utf8")).slice(0, 18);
    assert.equal(path, manual, `SSRI method path mismatch for ${name}`);
    methodPaths[name] = path;
    console.log(`  ${name.padEnd(18)} -> ${path}`);
  }

  // 2. Inspect official Testnet xUDT OutPoint using ccc.ssri.Trait
  const client = new ccc.ClientPublicTestnet();
  const xudtInfo = await client.getKnownScript(ccc.KnownScript.XUdt);
  const codeOutPoint = xudtInfo.cellDeps[0].cellDep.outPoint;
  console.log(
    `\n[TESTNET RPC] Target Script OutPoint : ${codeOutPoint.txHash}:${ccc.numToHex(codeOutPoint.index)}`
  );

  // 3. Optional live SSRI JSON-RPC call when SSRI_SERVER_URL is provided
  const ssriUrl = process.env.SSRI_SERVER_URL?.trim();
  if (!ssriUrl) {
    const trait = new ccc.ssri.Trait(codeOutPoint, null);
    assert.equal(trait.code.txHash, codeOutPoint.txHash);
    console.log("[INFO] SSRI_SERVER_URL is not configured.");
    console.log(
      "       Live SSRI execution requires an SSRI-enabled executor (ckb-ssri-server)."
    );
    console.log(
      "       To test live method discovery, start ckb-ssri-server and run:"
    );
    console.log("         $env:SSRI_SERVER_URL='http://127.0.0.1:9090'; pnpm run ex03:ssri");
    process.exit(0);
  }

  const executor = new ccc.ssri.ExecutorJsonRpc(ssriUrl);
  const trait = new ccc.ssri.Trait(codeOutPoint, executor);
  try {
    const versionRes = await trait.version();
    const methodsRes = await trait.getMethods();
    console.log(`[SSRI RPC] Server   : ${ssriUrl}`);
    console.log(`[SSRI RPC] Version  : ${versionRes.res}`);
    console.log(`[SSRI RPC] Methods  : ${methodsRes.res.join(", ")}`);
  } catch (err) {
    console.log(`[SSRI RPC] Could not reach ${ssriUrl}: ${err instanceof Error ? err.message : String(err)}`);
  }

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
