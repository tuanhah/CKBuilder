import { ccc } from "@ckb-ccc/connector-react";
import {
  TICKET_STATUS_USED,
  TICKET_STATUS_VALID,
  decodeTicketState,
  encodeTicketState,
  ticketStatusLabel,
} from "@ticket-codec";

export const TESTNET_EXPLORER = "https://pudge.explorer.nervos.org";
const STORAGE_KEY = "ckbuilder_w05_ticket_playground_v1";

export interface TicketContractInfo {
  network: string;
  contractName: string;
  deploymentStatus: "pending_deployment" | "committed";
  txHash: string | null;
  outPoint: { txHash: string; index: string } | null;
  codeHash: string | null;
  hashType: "type" | "data2";
  typeIdArgs: string | null;
  cellDep: { outPoint: { txHash: string; index: string }; depType: "code" } | null;
  binarySizeBytes: number;
  binarySha256: string;
}

export interface InspectedTicket {
  sporeId: `0x${string}`;
  sporeOutPoint: { txHash: string; index: string };
  ownerAddress: string;
  contentType: string;
  contentText: string;
  stateTypeId: `0x${string}` | null;
  stateOutPoint: { txHash: string; index: string } | null;
  organizerLockHash: `0x${string}` | null;
  eventId: bigint | null;
  status: "Valid" | "Used" | "No State Cell";
}

export interface TxHistoryItem {
  action: "Deploy" | "Mint Ticket" | "Transfer" | "Check In";
  txHash: string;
  status: "pending" | "committed" | "rejected" | "failed";
  detail: string;
  timestamp: string;
}

export function formatError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const low = msg.toLowerCase();
  if (low.includes("duplicate check-in")) {
    return msg;
  }
  if (low.includes("user reject") || low.includes("cancel") || low.includes("denied")) {
    return "Signature rejected in wallet.";
  }
  if (low.includes("insufficient") || low.includes("not enough")) {
    return `Insufficient CKB on Testnet (${msg}). Fund at https://faucet.nervos.org/.`;
  }
  if (low.includes("error code 7")) {
    return "Rejected by contract (code 7): duplicate check-in — ticket is already Used.";
  }
  if (low.includes("error code 8")) {
    return "Rejected by contract (code 8): unauthorized — organizer wallet signature required.";
  }
  if (low.includes("error code 10")) {
    return "Rejected by contract (code 10): bound Spore Cell missing from transaction.";
  }
  return msg;
}

export function loadPersisted(): {
  contractInfo?: TicketContractInfo;
  lastSporeId?: string;
  lastStateTypeId?: string;
  history?: TxHistoryItem[];
} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function savePersisted(data: {
  contractInfo?: TicketContractInfo;
  lastSporeId?: string;
  lastStateTypeId?: string;
  history?: TxHistoryItem[];
}) {
  try {
    const prev = loadPersisted();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...prev, ...data }));
  } catch {
    // Ignore storage errors
  }
}

async function retryLookup<T>(
  fn: () => Promise<T | null | undefined>,
  maxAttempts = 6,
  delayMs = 2000
): Promise<T | null> {
  for (let i = 0; i < maxAttempts; i++) {
    const result = await fn();
    if (result) return result;
    if (i < maxAttempts - 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  return null;
}

export async function loadContractInfo(): Promise<TicketContractInfo> {
  const res = await fetch("/contract-info.json", { cache: "no-store" });
  const fileInfo = (await res.json()) as TicketContractInfo;
  if (fileInfo.deploymentStatus === "committed" && fileInfo.txHash) {
    return fileInfo;
  }
  const saved = loadPersisted().contractInfo;
  if (saved?.deploymentStatus === "committed" && saved.txHash) {
    return saved;
  }
  return fileInfo;
}

/**
 * Dynamically resolves the live Code Cell via Type ID when deployed with hash_type="type",
 * falling back to the recorded CellDep OutPoint.
 */
export async function resolveCodeCellDep(
  client: ccc.Client,
  info: TicketContractInfo
): Promise<ccc.CellDepLike> {
  if (info.typeIdArgs && info.hashType === "type") {
    const typeIdScript = await ccc.Script.fromKnownScript(
      client,
      ccc.KnownScript.TypeId,
      info.typeIdArgs
    );
    const res = await client.findCellsPaged(
      { script: typeIdScript, scriptType: "type", scriptSearchMode: "exact" },
      "desc",
      1
    );
    if (res.cells[0]) {
      return { outPoint: res.cells[0].outPoint, depType: "code" };
    }
  }
  if (!info.cellDep) {
    throw new Error("ticket-state contract is not deployed yet.");
  }
  return {
    outPoint: {
      txHash: info.cellDep.outPoint.txHash,
      index: info.cellDep.outPoint.index,
    },
    depType: "code",
  };
}

export async function deployTicketStateContract(
  signer: ccc.Signer,
  client: ccc.Client,
  baseInfo: TicketContractInfo,
  onStatus: (s: string) => void
): Promise<{ contractInfo: TicketContractInfo; txHash: string }> {
  const address = await signer.getRecommendedAddress();
  if (!address.startsWith("ckt1")) {
    throw new Error("Switch wallet to CKB Testnet (ckt1...).");
  }

  onStatus("Loading ticket-state RISC-V binary...");
  const binRes = await fetch("/ticket-state.bin", { cache: "no-store" });
  if (!binRes.ok) throw new Error("Could not load /ticket-state.bin");
  const binary = new Uint8Array(await binRes.arrayBuffer());

  const { script: lock } = await ccc.Address.fromString(address, client);
  const placeholderTypeId = await ccc.Script.fromKnownScript(
    client,
    ccc.KnownScript.TypeId,
    "0x" + "00".repeat(32)
  );
  const tempOut = ccc.CellOutput.from({ lock, type: placeholderTypeId, capacity: 0n });
  const requiredCap = ccc.fixedPointFrom(BigInt(tempOut.occupiedSize + binary.length));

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

  onStatus("Waiting for wallet approval (Deploy ticket-state)...");
  const txHash = await signer.sendTransaction(tx);

  onStatus(`Deployment broadcast (${txHash.slice(0, 12)}...). Waiting for commit...`);
  const txRes = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  if (!txRes || txRes.status !== "committed") {
    throw new Error(`Deployment not committed (status=${txRes?.status ?? "timeout"}).`);
  }

  const info: TicketContractInfo = {
    ...baseInfo,
    deploymentStatus: "committed",
    txHash,
    outPoint: { txHash, index: "0x0" },
    codeHash: typeIdScript.hash(),
    hashType: "type",
    typeIdArgs,
    cellDep: { outPoint: { txHash, index: "0x0" }, depType: "code" },
    binarySizeBytes: binary.length,
  };

  return { contractInfo: info, txHash };
}

/**
 * Mints a standard Spore NFT Ticket AND a bound `ticket-state` Cell (status = Valid)
 * in a single atomic transaction signed by the organizer wallet.
 */
export async function mintTicketWithState(
  signer: ccc.Signer,
  client: ccc.Client,
  contractInfo: TicketContractInfo,
  eventIdInput: string,
  ticketLabel: string,
  onStatus: (s: string) => void
): Promise<{ sporeId: `0x${string}`; stateTypeId: `0x${string}`; txHash: string }> {
  if (contractInfo.deploymentStatus !== "committed" || !contractInfo.codeHash) {
    throw new Error("Deploy the ticket-state contract first.");
  }

  const address = await signer.getRecommendedAddress();
  if (!address.startsWith("ckt1")) {
    throw new Error("Switch wallet to CKB Testnet (ckt1...).");
  }

  const eventId = BigInt(eventIdInput.trim() || "20260501");
  const { script: organizerLock } = await ccc.Address.fromString(address, client);

  // 1. Assemble standard Spore NFT output via official @ckb-ccc/spore
  const payload = JSON.stringify({
    name: ticketLabel.trim() || "Event Ticket",
    eventId: eventId.toString(),
  });
  const { tx, id: sporeId } = await ccc.spore.createSpore({
    signer,
    data: {
      contentType: "application/json",
      content: ccc.bytesFrom(payload, "utf8"),
    },
  });

  // 2. Append the bound TicketState Cell (Type ID = hashTypeId(inputs[0], stateOutputIndex))
  const stateOutputIndex = tx.outputs.length;
  const stateTypeId = ccc.hashTypeId(tx.inputs[0], stateOutputIndex);
  const stateTypeScript = ccc.Script.from({
    codeHash: contractInfo.codeHash,
    hashType: contractInfo.hashType,
    args: stateTypeId,
  });

  const encodedState = encodeTicketState({
    sporeId: sporeId as `0x${string}`,
    organizerLockHash: organizerLock.hash() as `0x${string}`,
    eventId,
    status: TICKET_STATUS_VALID,
  });

  const stateOut = ccc.CellOutput.from({
    lock: organizerLock,
    type: stateTypeScript,
    capacity: 0n,
  });
  stateOut.capacity = ccc.fixedPointFrom(
    BigInt(stateOut.occupiedSize + ccc.bytesFrom(encodedState).length)
  );
  tx.addOutput(stateOut, encodedState);

  const codeDep = await resolveCodeCellDep(client, contractInfo);
  tx.addCellDeps(codeDep);

  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  onStatus("Waiting for wallet approval (Mint Spore + Ticket State)...");
  const txHash = await signer.sendTransaction(tx);

  onStatus(`Mint broadcast (${txHash.slice(0, 12)}...). Waiting for commit...`);
  const txRes = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  if (!txRes || txRes.status !== "committed") {
    throw new Error(`Mint tx not committed (status=${txRes?.status ?? "timeout"}).`);
  }

  return {
    sporeId: sporeId as `0x${string}`,
    stateTypeId: stateTypeId as `0x${string}`,
    txHash,
  };
}

export async function inspectTicketOnChain(
  client: ccc.Client,
  contractInfo: TicketContractInfo | null,
  sporeId: string,
  stateTypeId?: string
): Promise<InspectedTicket> {
  const cleanSporeId = sporeId.trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(cleanSporeId)) {
    throw new Error("Invalid Ticket (Spore) ID: expected 32-byte 0x hex.");
  }

  const foundSpore = await retryLookup(() => ccc.spore.findSpore(client, cleanSporeId));
  if (!foundSpore) {
    throw new Error("Spore Ticket not found live on CKB Testnet (check ID or wait for indexer).");
  }

  const ownerAddress = ccc.Address.fromScript(
    foundSpore.cell.cellOutput.lock,
    client
  ).toString();
  const contentText = new TextDecoder().decode(ccc.bytesFrom(foundSpore.sporeData.content));

  let matchedStateCell: ccc.Cell | null = null;
  if (contractInfo?.deploymentStatus === "committed" && contractInfo.codeHash) {
    const cleanStateId = stateTypeId?.trim();
    if (cleanStateId && /^0x[0-9a-fA-F]{64}$/.test(cleanStateId)) {
      const stateScript = ccc.Script.from({
        codeHash: contractInfo.codeHash,
        hashType: contractInfo.hashType,
        args: cleanStateId,
      });
      matchedStateCell = await retryLookup(async () => {
        const res = await client.findCellsPaged(
          { script: stateScript, scriptType: "type", scriptSearchMode: "exact" },
          "desc",
          1
        );
        return res.cells[0] ?? null;
      });
    } else {
      // Fallback: scan live ticket-state cells for one whose decoded sporeId matches
      const res = await client.findCellsPaged(
        {
          script: {
            codeHash: contractInfo.codeHash,
            hashType: contractInfo.hashType,
            args: "0x",
          },
          scriptType: "type",
          scriptSearchMode: "prefix",
        },
        "desc",
        50
      );
      for (const c of res.cells) {
        try {
          const decoded = decodeTicketState(c.outputData);
          if (decoded.sporeId.toLowerCase() === cleanSporeId.toLowerCase()) {
            matchedStateCell = c;
            break;
          }
        } catch {
          // Ignore malformed cells
        }
      }
    }
  }

  if (!matchedStateCell || !matchedStateCell.cellOutput.type) {
    return {
      sporeId: cleanSporeId as `0x${string}`,
      sporeOutPoint: {
        txHash: foundSpore.cell.outPoint.txHash,
        index: ccc.numToHex(foundSpore.cell.outPoint.index),
      },
      ownerAddress,
      contentType: foundSpore.sporeData.contentType,
      contentText,
      stateTypeId: null,
      stateOutPoint: null,
      organizerLockHash: null,
      eventId: null,
      status: "No State Cell",
    };
  }

  const decoded = decodeTicketState(matchedStateCell.outputData);
  const label = ticketStatusLabel(decoded.status);
  return {
    sporeId: cleanSporeId as `0x${string}`,
    sporeOutPoint: {
      txHash: foundSpore.cell.outPoint.txHash,
      index: ccc.numToHex(foundSpore.cell.outPoint.index),
    },
    ownerAddress,
    contentType: foundSpore.sporeData.contentType,
    contentText,
    stateTypeId: matchedStateCell.cellOutput.type.args as `0x${string}`,
    stateOutPoint: {
      txHash: matchedStateCell.outPoint.txHash,
      index: ccc.numToHex(matchedStateCell.outPoint.index),
    },
    organizerLockHash: decoded.organizerLockHash,
    eventId: decoded.eventId,
    status: label === "Valid" || label === "Used" ? label : "No State Cell",
  };
}

export async function transferSporeTicket(
  signer: ccc.Signer,
  client: ccc.Client,
  sporeId: `0x${string}`,
  recipientAddress: string,
  onStatus: (s: string) => void
): Promise<string> {
  const toAddr = recipientAddress.trim();
  if (!toAddr.startsWith("ckt1")) {
    throw new Error("Recipient must be a valid CKB Testnet address (ckt1...).");
  }
  const { script: toLock } = await ccc.Address.fromString(toAddr, client);

  const { tx } = await ccc.spore.transferSpore({
    signer,
    id: sporeId,
    to: toLock,
  });
  await tx.completeFeeBy(signer);

  onStatus("Waiting for wallet approval (Transfer Spore Ticket)...");
  const txHash = await signer.sendTransaction(tx);

  onStatus(`Transfer broadcast (${txHash.slice(0, 12)}...). Waiting for commit...`);
  const txRes = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  if (!txRes || txRes.status !== "committed") {
    throw new Error(`Transfer not committed (status=${txRes?.status ?? "timeout"}).`);
  }
  return txHash;
}

export async function checkInTicketOnChain(
  signer: ccc.Signer,
  client: ccc.Client,
  contractInfo: TicketContractInfo,
  ticket: InspectedTicket,
  onStatus: (s: string) => void
): Promise<string> {
  if (!ticket.stateOutPoint || !ticket.stateTypeId || !ticket.organizerLockHash || ticket.eventId === null) {
    throw new Error("No live Ticket State Cell found for this ticket.");
  }
  if (ticket.status === "Used") {
    throw new Error("Duplicate check-in rejected: Ticket status is already Used.");
  }

  const address = await signer.getRecommendedAddress();
  if (!address.startsWith("ckt1")) {
    throw new Error("Switch wallet to CKB Testnet (ckt1...).");
  }

  // Re-verify both state cell and bound Spore cell are live
  const liveState = await client.getCellLive(ticket.stateOutPoint, true);
  if (!liveState || !liveState.cellOutput.type) {
    throw new Error("Stale Ticket State Cell. Click Inspect / Refresh.");
  }
  const liveSpore = await client.getCellLive(ticket.sporeOutPoint, false);
  if (!liveSpore) {
    throw new Error("Bound Spore Cell outpoint is stale. Click Inspect / Refresh.");
  }

  const decoded = decodeTicketState(liveState.outputData);
  if (decoded.status === TICKET_STATUS_USED) {
    throw new Error("Duplicate check-in rejected: on-chain state is already Used.");
  }

  const nextData = encodeTicketState({
    sporeId: decoded.sporeId,
    organizerLockHash: decoded.organizerLockHash,
    eventId: decoded.eventId,
    status: TICKET_STATUS_USED,
  });

  const codeDep = await resolveCodeCellDep(client, contractInfo);
  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: liveState.outPoint }],
    outputs: [
      {
        lock: liveState.cellOutput.lock,
        type: liveState.cellOutput.type,
        capacity: liveState.cellOutput.capacity,
      },
    ],
    outputsData: [nextData],
  });

  // Include both contract Code CellDep and bound Spore CellDep (read-only proof of asset binding)
  tx.addCellDeps(codeDep, { outPoint: liveSpore.outPoint, depType: "code" });

  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  onStatus("Waiting for wallet approval (Check In: Valid -> Used)...");
  const txHash = await signer.sendTransaction(tx);

  onStatus(`Check-in broadcast (${txHash.slice(0, 12)}...). Waiting for commit...`);
  const txRes = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  if (!txRes || txRes.status !== "committed") {
    throw new Error(`Check-in not committed (status=${txRes?.status ?? "timeout"}).`);
  }
  return txHash;
}
