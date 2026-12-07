import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { ccc } from "@ckb-ccc/connector-react";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const exerciseRoot = path.resolve(__dirname, "..");

dotenv.config({ path: path.join(exerciseRoot, ".env") });

const BINARY_PATH = path.join(
  exerciseRoot,
  "contracts",
  "counter-type",
  "target",
  "riscv64imac-unknown-none-elf",
  "release",
  "counter-type"
);
const CONTRACT_INFO_PATH = path.join(__dirname, "contract-info.json");
const FRONTEND_CONTRACT_INFO_PATH = path.join(
  exerciseRoot,
  "frontend",
  "public",
  "contract-info.json"
);

async function main() {
  console.log("=== CKBuilder Week 04 - Exercise 06: Counter Type Deployment (Testnet) ===");

  if (!fs.existsSync(BINARY_PATH)) {
    console.error(`Compiled contract binary not found at: ${BINARY_PATH}`);
    console.error("Build it first with: cargo build --release --target riscv64imac-unknown-none-elf");
    process.exit(1);
  }

  const binary = fs.readFileSync(BINARY_PATH);
  const sha256 = crypto.createHash("sha256").update(binary).digest("hex").toUpperCase();
  const codeHash = ccc.hashCkb(binary);
  const hashType = "data2" as const;

  console.log(`Contract binary : ${BINARY_PATH}`);
  console.log(`Binary size     : ${binary.length} bytes (${(binary.length / 1024).toFixed(2)} KiB)`);
  console.log(`SHA-256 (file)  : ${sha256}`);
  console.log(`CKB code_hash   : ${codeHash} (Blake2b-256, hash_type=${hashType})`);

  const privateKey = process.env.DEPLOYER_PRIVATE_KEY?.trim();
  if (!privateKey) {
    console.log("");
    console.log("No DEPLOYER_PRIVATE_KEY found in .env.");
    console.log("You have two safe ways to deploy to CKB Testnet:");
    console.log("  Option A (Recommended — no private key export): Start the frontend (`pnpm dev`)");
    console.log("            connect your UTXO Global Testnet wallet, and click 'Deploy Contract'.");
    console.log("  Option B (CLI): Copy .env.example to .env, set a funded Testnet DEPLOYER_PRIVATE_KEY,");
    console.log("            and re-run: pnpm --dir frontend run deploy:contract");
    process.exit(1);
  }

  const client = new ccc.ClientPublicTestnet();
  const signer = new ccc.SignerCkbPrivateKey(client, privateKey);

  const deployerAddress = await signer.getRecommendedAddress();
  if (!deployerAddress.startsWith("ckt1")) {
    console.error(`Refusing to deploy: address ${deployerAddress} is not a CKB Testnet (ckt1...) address.`);
    process.exit(1);
  }

  const balance = await signer.getBalance();
  const { script: lock } = await ccc.Address.fromString(deployerAddress, client);

  const tempOutput = ccc.CellOutput.from({ lock, capacity: 0n });
  const occupiedBytes = BigInt(tempOutput.occupiedSize + binary.length);
  const requiredCapacity = ccc.fixedPointFrom(occupiedBytes);

  console.log(`Network         : CKB Testnet (Pudge)`);
  console.log(`Deployer        : ${deployerAddress}`);
  console.log(`Balance         : ${ccc.fixedPointToString(balance)} CKB`);
  console.log(`Required cap    : ${ccc.fixedPointToString(requiredCapacity)} CKB (${occupiedBytes} bytes)`);

  if (balance < requiredCapacity + ccc.fixedPointFrom("1")) {
    console.error("Insufficient CKB balance on Testnet. Fund your address via https://faucet.nervos.org/");
    process.exit(1);
  }

  const tx = ccc.Transaction.from({
    outputs: [{ lock, capacity: requiredCapacity }],
    outputsData: [ccc.hexFrom(binary)],
  });

  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  console.log("Broadcasting deployment transaction to CKB Testnet...");
  const txHash = await signer.sendTransaction(tx);
  console.log(`Transaction sent: ${txHash}`);
  console.log("Waiting for transaction to reach 'committed' status (up to 3 minutes)...");

  const txRes = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  if (!txRes || txRes.status !== "committed") {
    console.error(`Deployment transaction did not reach committed status (status=${txRes?.status ?? "unknown"}).`);
    process.exit(1);
  }

  const liveCell = await client.getCellLive({ txHash, index: 0 }, true);
  if (!liveCell) {
    console.error("Deployment code cell is not live on Testnet RPC.");
    process.exit(1);
  }

  const onChainHash = ccc.hashCkb(liveCell.outputData);
  if (onChainHash !== codeHash) {
    console.error(`On-chain code_hash mismatch: expected ${codeHash}, got ${onChainHash}`);
    process.exit(1);
  }

  const info = {
    network: "CKB Testnet",
    rpcUrl: "https://testnet.ckb.dev/",
    explorerBaseUrl: "https://pudge.explorer.nervos.org",
    contractName: "counter-type",
    contractVariant: "counter-type-opt (debug-assertions = false)",
    deploymentStatus: "committed",
    txHash,
    outputIndex: 0,
    outPoint: {
      txHash,
      index: "0x0",
    },
    codeHash,
    hashType,
    cellDep: {
      outPoint: {
        txHash,
        index: "0x0",
      },
      depType: "code",
    },
    binarySizeBytes: binary.length,
    binarySha256: sha256,
    occupiedCapacityShannons: liveCell.cellOutput.capacity.toString(),
    occupiedCapacityCkb: ccc.fixedPointToString(liveCell.cellOutput.capacity),
    deployerAddress,
    deployedAt: new Date().toISOString(),
  };

  fs.writeFileSync(CONTRACT_INFO_PATH, JSON.stringify(info, null, 2) + "\n");
  fs.writeFileSync(FRONTEND_CONTRACT_INFO_PATH, JSON.stringify(info, null, 2) + "\n");

  console.log("");
  console.log("Deployment committed and verified on CKB Testnet!");
  console.log(`Saved metadata to: ${CONTRACT_INFO_PATH}`);
  console.log(`Explorer: https://pudge.explorer.nervos.org/transaction/${txHash}`);
}

main().catch((err) => {
  console.error("Deployment failed:", err);
  process.exit(1);
});
