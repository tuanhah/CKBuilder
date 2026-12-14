import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { ccc } from "@ckb-ccc/connector-react";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ex03Root = path.resolve(__dirname, "..");
const week05Root = path.resolve(ex03Root, "..");

dotenv.config({ path: path.join(week05Root, ".env") });

const BINARY_PATH = path.join(
  ex03Root,
  "contracts",
  "ticket-state",
  "target",
  "riscv64imac-unknown-none-elf",
  "release",
  "ticket-state"
);
const DEPLOYMENT_JSON = path.join(ex03Root, "deployment", "contract-info.json");
const FRONTEND_JSON = path.join(
  week05Root,
  "04_ticket_playground",
  "public",
  "contract-info.json"
);

async function main() {
  console.log("Deploy ticket-state (Type ID, CKB Testnet)");

  if (!fs.existsSync(BINARY_PATH)) {
    console.error(`Binary not found: ${BINARY_PATH}`);
    process.exit(1);
  }

  const binary = fs.readFileSync(BINARY_PATH);
  const sha256 = crypto.createHash("sha256").update(binary).digest("hex").toUpperCase();
  const dataCodeHash = ccc.hashCkb(binary);

  console.log(`Binary size     : ${binary.length} bytes`);
  console.log(`File SHA-256    : ${sha256}`);
  console.log(`Data code_hash  : ${dataCodeHash} (for hash_type=data2)`);

  const privateKey = process.env.DEPLOYER_PRIVATE_KEY?.trim();
  if (!privateKey) {
    console.log("\nNo DEPLOYER_PRIVATE_KEY set in week-05/.env.");
    console.log("You can deploy safely in two ways:");
    console.log("  1. Start the Ticket Playground (`pnpm run ex04:dev`), connect UTXO Global, and click 'Deploy Contract'.");
    console.log("  2. Or set DEPLOYER_PRIVATE_KEY in week-05/.env (Testnet only) and re-run `pnpm run ex03:deploy`.");
    process.exit(1);
  }

  const client = new ccc.ClientPublicTestnet();
  const signer = new ccc.SignerCkbPrivateKey(client, privateKey);
  const address = await signer.getRecommendedAddress();
  if (!address.startsWith("ckt1")) {
    console.error(`Refusing to deploy: ${address} is not a CKB Testnet address.`);
    process.exit(1);
  }

  const { script: lock } = await ccc.Address.fromString(address, client);
  const placeholderTypeId = await ccc.Script.fromKnownScript(
    client,
    ccc.KnownScript.TypeId,
    "0x" + "00".repeat(32)
  );
  const tempOut = ccc.CellOutput.from({ lock, type: placeholderTypeId, capacity: 0n });
  const requiredCap = ccc.fixedPointFrom(BigInt(tempOut.occupiedSize + binary.length));

  // Deploy Code Cell with a Type ID Type Script so dependents can resolve it dynamically via hash_type="type"
  const tx = ccc.Transaction.from({
    outputs: [{ lock, type: placeholderTypeId, capacity: requiredCap }],
    outputsData: [ccc.hexFrom(binary)],
  });
  await tx.completeInputsAtLeastOne(signer);

  const typeIdArgs = ccc.hashTypeId(tx.inputs[0], 0);
  const typeIdScript = await ccc.Script.fromKnownScript(
    client,
    ccc.KnownScript.TypeId,
    typeIdArgs
  );
  tx.outputs[0].type = typeIdScript;

  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  console.log(`Deployer        : ${address}`);
  console.log(`Type ID args    : ${typeIdArgs}`);
  console.log(`Type code_hash  : ${typeIdScript.hash()} (for hash_type=type)`);
  console.log(`Required cap    : ${ccc.fixedPointToString(tx.outputs[0].capacity)} CKB`);

  const txHash = await signer.sendTransaction(tx);
  console.log(`Broadcast tx    : ${txHash}`);
  console.log("Waiting for committed status...");

  const res = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  if (!res || res.status !== "committed") {
    console.error(`Deployment not committed (status=${res?.status ?? "timeout"})`);
    process.exit(1);
  }

  const live = await client.getCellLive({ txHash, index: 0 }, true);
  if (!live) {
    console.error("Deployed code cell not live on Testnet RPC.");
    process.exit(1);
  }

  const info = {
    network: "CKB Testnet",
    contractName: "ticket-state",
    deploymentStatus: "committed",
    txHash,
    outPoint: { txHash, index: "0x0" },
    codeHash: typeIdScript.hash(),
    hashType: "type",
    dataCodeHash,
    typeIdArgs,
    cellDep: { outPoint: { txHash, index: "0x0" }, depType: "code" },
    binarySizeBytes: binary.length,
    binarySha256: sha256,
    occupiedCapacityCkb: ccc.fixedPointToString(live.cellOutput.capacity),
    deployerAddress: address,
    deployedAt: new Date().toISOString(),
  };

  fs.writeFileSync(DEPLOYMENT_JSON, JSON.stringify(info, null, 2) + "\n");
  fs.writeFileSync(FRONTEND_JSON, JSON.stringify(info, null, 2) + "\n");
  console.log("Deployment committed and saved to contract-info.json!");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
