import { ccc } from "@ckb-ccc/connector-react";
import type {
  ContractInfo,
  CounterCellState,
  CounterTxRecord,
  OutPointJson,
  PersistedPlaygroundMeta,
} from "../types/counter";

export const U64_MAX = 18446744073709551615n;
export const TESTNET_EXPLORER = "https://pudge.explorer.nervos.org";
const STORAGE_KEY = "ckbuilder_w04_ex06_counter_meta_v1";

export function encodeU64Le(value: bigint): `0x${string}` {
  if (value < 0n || value > U64_MAX) {
    throw new Error(`Counter value ${value.toString()} is outside u64 range.`);
  }
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  view.setBigUint64(0, value, true);
  return ccc.hexFrom(new Uint8Array(buf)) as `0x${string}`;
}

export function decodeU64Le(hexData: string): bigint {
  const bytes = ccc.bytesFrom(hexData);
  if (bytes.length !== 8) {
    throw new Error(
      `Invalid Counter Cell data length: expected 8 bytes, got ${bytes.length} bytes.`
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getBigUint64(0, true);
}

export function generateCounterArgs(): `0x${string}` {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return ccc.hexFrom(bytes) as `0x${string}`;
}

export function isTestnetAddress(address: string): boolean {
  return address.startsWith("ckt1");
}

export function formatFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes("reject") || lower.includes("cancel") || lower.includes("denied")) {
    return "Transaction signature was rejected in your wallet.";
  }
  if (lower.includes("insufficient") || lower.includes("not enough capacity")) {
    return "Insufficient CKB balance on Testnet. Please fund your wallet via https://faucet.nervos.org/.";
  }
  if (lower.includes("dead") || lower.includes("unknown") || lower.includes("stale")) {
    return `Stale or already consumed Counter Cell. Click 'Refresh On-chain State' to resync. (${raw})`;
  }
  if (lower.includes("fetch") || lower.includes("network") || lower.includes("rpc")) {
    return `CKB Testnet RPC request failed. Please check your connection and retry. (${raw})`;
  }
  return raw;
}

export function loadPersistedMeta(): PersistedPlaygroundMeta {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as PersistedPlaygroundMeta;
  } catch {
    return {};
  }
}

export function savePersistedMeta(meta: PersistedPlaygroundMeta): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchContractInfo(): Promise<ContractInfo> {
  const res = await fetch("/contract-info.json", { cache: "no-store" });
  if (!res.ok) {
    throw new Error("Could not load /contract-info.json");
  }
  const fileInfo = (await res.json()) as ContractInfo;
  if (fileInfo.deploymentStatus === "committed" && fileInfo.txHash && fileInfo.cellDep) {
    return fileInfo;
  }

  const persisted = loadPersistedMeta();
  if (
    persisted.contractInfo &&
    persisted.contractInfo.deploymentStatus === "committed" &&
    persisted.contractInfo.txHash &&
    persisted.contractInfo.codeHash === fileInfo.codeHash
  ) {
    return persisted.contractInfo;
  }

  return fileInfo;
}

export async function verifyDeployedCodeCell(
  client: ccc.Client,
  info: ContractInfo
): Promise<{ isLive: boolean; capacityCkb: string | null }> {
  if (!info.outPoint) {
    return { isLive: false, capacityCkb: null };
  }
  const cell = await client.getCellLive(
    { txHash: info.outPoint.txHash, index: info.outPoint.index },
    true
  );
  if (!cell) {
    return { isLive: false, capacityCkb: null };
  }
  const onChainHash = ccc.hashCkb(cell.outputData);
  return {
    isLive: onChainHash === info.codeHash,
    capacityCkb: ccc.fixedPointToString(cell.cellOutput.capacity),
  };
}

export async function deployContractFromWallet(
  signer: ccc.Signer,
  client: ccc.Client,
  baseInfo: ContractInfo,
  onStatus: (status: string) => void
): Promise<{ contractInfo: ContractInfo; txRecord: CounterTxRecord }> {
  const address = await signer.getRecommendedAddress();
  if (!isTestnetAddress(address)) {
    throw new Error("Wrong network: connected wallet must use a CKB Testnet (ckt1...) address.");
  }

  onStatus("Loading compiled counter-type RISC-V binary...");
  const binRes = await fetch("/counter-type.bin", { cache: "no-store" });
  if (!binRes.ok) {
    throw new Error("Failed to load /counter-type.bin from public assets.");
  }
  const binary = new Uint8Array(await binRes.arrayBuffer());
  const codeHash = ccc.hashCkb(binary);

  if (codeHash !== baseInfo.codeHash) {
    throw new Error(
      `Binary code_hash mismatch: expected ${baseInfo.codeHash}, got ${codeHash}.`
    );
  }

  const { script: lock } = await ccc.Address.fromString(address, client);
  const tempOutput = ccc.CellOutput.from({ lock, capacity: 0n });
  const occupiedBytes = BigInt(tempOutput.occupiedSize + binary.length);
  const requiredCapacity = ccc.fixedPointFrom(occupiedBytes);

  const balance = await signer.getBalance();
  if (balance < requiredCapacity + ccc.fixedPointFrom("1")) {
    throw new Error(
      `Insufficient CKB: deploying this ${binary.length}-byte contract requires ~${ccc.fixedPointToString(
        requiredCapacity
      )} CKB plus fee, but wallet has ${ccc.fixedPointToString(balance)} CKB.`
    );
  }

  const tx = ccc.Transaction.from({
    outputs: [{ lock, capacity: requiredCapacity }],
    outputsData: [ccc.hexFrom(binary)],
  });

  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  onStatus("Waiting for wallet approval to deploy Counter Type Script...");
  const txHash = await signer.sendTransaction(tx);

  onStatus(`Deployment broadcast (${txHash.slice(0, 12)}...). Waiting for committed status...`);
  const txRes = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  if (!txRes || txRes.status !== "committed") {
    throw new Error(
      `Deployment transaction did not reach committed status (status: ${txRes?.status ?? "timeout"}).`
    );
  }

  const liveCell = await client.getCellLive({ txHash, index: 0 }, true);
  if (!liveCell) {
    throw new Error("Deployed code cell could not be confirmed live via Testnet RPC.");
  }

  const onChainHash = ccc.hashCkb(liveCell.outputData);
  if (onChainHash !== codeHash) {
    throw new Error("On-chain deployed binary hash does not match expected code_hash.");
  }

  const deployedInfo: ContractInfo = {
    ...baseInfo,
    deploymentStatus: "committed",
    txHash,
    outputIndex: 0,
    outPoint: { txHash, index: "0x0" },
    codeHash,
    hashType: "data2",
    cellDep: {
      outPoint: { txHash, index: "0x0" },
      depType: "code",
    },
    binarySizeBytes: binary.length,
    occupiedCapacityShannons: liveCell.cellOutput.capacity.toString(),
    occupiedCapacityCkb: ccc.fixedPointToString(liveCell.cellOutput.capacity),
    deployerAddress: address,
    deployedAt: new Date().toISOString(),
  };

  const txRecord: CounterTxRecord = {
    operation: "deploy",
    previousValue: null,
    newValue: null,
    txHash,
    status: "committed",
    timestamp: new Date().toISOString(),
    consumedOutPoint: null,
    createdOutPoint: { txHash, index: "0x0" },
  };

  return { contractInfo: deployedInfo, txRecord };
}

export async function initializeCounter(
  signer: ccc.Signer,
  client: ccc.Client,
  contractInfo: ContractInfo,
  onStatus: (status: string) => void
): Promise<{ cell: CounterCellState; txRecord: CounterTxRecord }> {
  if (contractInfo.deploymentStatus !== "committed" || !contractInfo.cellDep) {
    throw new Error("Counter Type Script is not deployed on Testnet yet.");
  }

  const address = await signer.getRecommendedAddress();
  if (!isTestnetAddress(address)) {
    throw new Error("Wrong network: connected wallet must use a CKB Testnet (ckt1...) address.");
  }

  const { script: lock } = await ccc.Address.fromString(address, client);
  const args = generateCounterArgs();
  const typeScript = ccc.Script.from({
    codeHash: contractInfo.codeHash,
    hashType: contractInfo.hashType,
    args,
  });

  const initialData = encodeU64Le(0n);
  const tempOutput = ccc.CellOutput.from({ lock, type: typeScript, capacity: 0n });
  const occupiedBytes = BigInt(tempOutput.occupiedSize + 8);
  const requiredCapacity = ccc.fixedPointFrom(occupiedBytes);

  const balance = await signer.getBalance();
  if (balance < requiredCapacity + ccc.fixedPointFrom("1")) {
    throw new Error(
      `Insufficient CKB: Counter Cell requires ${ccc.fixedPointToString(
        requiredCapacity
      )} CKB plus fee.`
    );
  }

  const tx = ccc.Transaction.from({
    outputs: [{ lock, type: typeScript, capacity: requiredCapacity }],
    outputsData: [initialData],
  });

  tx.addCellDeps({
    outPoint: {
      txHash: contractInfo.cellDep.outPoint.txHash,
      index: contractInfo.cellDep.outPoint.index,
    },
    depType: contractInfo.cellDep.depType,
  });

  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  onStatus("Waiting for wallet approval to initialize Counter (0)...");
  const txHash = await signer.sendTransaction(tx);

  onStatus(`Initialize tx sent (${txHash.slice(0, 12)}...). Waiting for committed status...`);
  const txRes = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  if (!txRes || txRes.status !== "committed") {
    throw new Error(
      `Initialization transaction was not committed (status: ${txRes?.status ?? "timeout"}).`
    );
  }

  const newOutPoint: OutPointJson = { txHash, index: "0x0" };
  const verifiedCell = await fetchCounterCellByOutPoint(client, newOutPoint);
  if (!verifiedCell) {
    throw new Error("Initialized Counter Cell was not found live via Testnet RPC.");
  }

  const txRecord: CounterTxRecord = {
    operation: "initialize",
    previousValue: null,
    newValue: verifiedCell.value.toString(),
    txHash,
    status: "committed",
    timestamp: new Date().toISOString(),
    consumedOutPoint: null,
    createdOutPoint: newOutPoint,
  };

  return { cell: verifiedCell, txRecord };
}

export async function incrementCounter(
  signer: ccc.Signer,
  client: ccc.Client,
  contractInfo: ContractInfo,
  currentCell: CounterCellState,
  onStatus: (status: string) => void
): Promise<{ cell: CounterCellState; txRecord: CounterTxRecord }> {
  if (contractInfo.deploymentStatus !== "committed" || !contractInfo.cellDep) {
    throw new Error("Counter Type Script is not deployed on Testnet yet.");
  }

  const address = await signer.getRecommendedAddress();
  if (!isTestnetAddress(address)) {
    throw new Error("Wrong network: connected wallet must use a CKB Testnet (ckt1...) address.");
  }

  // Re-verify the Counter Cell is still live on-chain before building the transaction
  onStatus("Verifying live Counter Cell on CKB Testnet RPC...");
  const liveInputCell = await client.getCellLive(
    { txHash: currentCell.outPoint.txHash, index: currentCell.outPoint.index },
    true
  );
  if (!liveInputCell) {
    throw new Error(
      "Stale Counter Cell: this outpoint has already been consumed on-chain. Click Refresh."
    );
  }

  const onChainValue = decodeU64Le(liveInputCell.outputData);
  if (onChainValue >= U64_MAX) {
    throw new Error("Arithmetic overflow: Counter has reached u64::MAX and cannot increment.");
  }
  const nextValue = onChainValue + 1n;
  const nextData = encodeU64Le(nextValue);

  const typeScript = liveInputCell.cellOutput.type;
  if (!typeScript) {
    throw new Error("Selected input cell does not have a Counter Type Script.");
  }

  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: liveInputCell.outPoint }],
    outputs: [
      {
        lock: liveInputCell.cellOutput.lock,
        type: typeScript,
        capacity: liveInputCell.cellOutput.capacity,
      },
    ],
    outputsData: [nextData],
  });

  tx.addCellDeps({
    outPoint: {
      txHash: contractInfo.cellDep.outPoint.txHash,
      index: contractInfo.cellDep.outPoint.index,
    },
    depType: contractInfo.cellDep.depType,
  });

  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  onStatus(
    `Waiting for wallet approval to increment ${onChainValue.toString()} -> ${nextValue.toString()}...`
  );
  const txHash = await signer.sendTransaction(tx);

  onStatus(`Increment tx sent (${txHash.slice(0, 12)}...). Waiting for committed status...`);
  const txRes = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  if (!txRes || txRes.status !== "committed") {
    throw new Error(
      `Increment transaction was not committed (status: ${txRes?.status ?? "timeout"}).`
    );
  }

  // Verify old cell is consumed and replacement cell is live
  const oldStillLive = await client.getCellLive(
    { txHash: currentCell.outPoint.txHash, index: currentCell.outPoint.index },
    false
  );
  if (oldStillLive) {
    throw new Error("Previous Counter Cell is still reported live after confirmation.");
  }

  const newOutPoint: OutPointJson = { txHash, index: "0x0" };
  const verifiedNewCell = await fetchCounterCellByOutPoint(client, newOutPoint);
  if (!verifiedNewCell) {
    throw new Error("Replacement Counter Cell was not found live via Testnet RPC.");
  }

  const txRecord: CounterTxRecord = {
    operation: "increment",
    previousValue: onChainValue.toString(),
    newValue: verifiedNewCell.value.toString(),
    txHash,
    status: "committed",
    timestamp: new Date().toISOString(),
    consumedOutPoint: currentCell.outPoint,
    createdOutPoint: newOutPoint,
  };

  return { cell: verifiedNewCell, txRecord };
}

export async function fetchCounterCellByOutPoint(
  client: ccc.Client,
  outPoint: OutPointJson
): Promise<CounterCellState | null> {
  const cell = await client.getCellLive(
    { txHash: outPoint.txHash, index: outPoint.index },
    true
  );
  if (!cell || !cell.cellOutput.type) {
    return null;
  }

  const value = decodeU64Le(cell.outputData);
  return {
    value,
    outPoint: {
      txHash: cell.outPoint.txHash,
      index: ccc.numToHex(cell.outPoint.index),
    },
    codeHash: cell.cellOutput.type.codeHash,
    hashType: "data2",
    args: cell.cellOutput.type.args,
    capacityShannons: cell.cellOutput.capacity,
    capacityCkb: ccc.fixedPointToString(cell.cellOutput.capacity),
    rawDataHex: cell.outputData,
    isLive: true,
  };
}

export async function findLiveCounterByArgs(
  client: ccc.Client,
  contractInfo: ContractInfo,
  args: string
): Promise<CounterCellState | null> {
  const typeScript = ccc.Script.from({
    codeHash: contractInfo.codeHash,
    hashType: contractInfo.hashType,
    args,
  });

  const res = await client.findCellsPaged(
    {
      script: typeScript,
      scriptType: "type",
      scriptSearchMode: "exact",
    },
    "desc",
    10
  );

  const first = res.cells[0];
  if (!first || !first.cellOutput.type) {
    return null;
  }

  const value = decodeU64Le(first.outputData);
  return {
    value,
    outPoint: {
      txHash: first.outPoint.txHash,
      index: ccc.numToHex(first.outPoint.index),
    },
    codeHash: first.cellOutput.type.codeHash,
    hashType: "data2",
    args: first.cellOutput.type.args,
    capacityShannons: first.cellOutput.capacity,
    capacityCkb: ccc.fixedPointToString(first.cellOutput.capacity),
    rawDataHex: first.outputData,
    isLive: true,
  };
}
