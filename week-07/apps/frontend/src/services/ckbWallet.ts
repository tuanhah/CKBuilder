// CKB Testnet wallet helpers for Spore + ticket-state minting and on-chain check-in.
import { ccc } from "@ckb-ccc/connector-react";
import {
  DEPLOYED_TICKET_STATE_CONTRACT,
  TICKET_STATUS_USED,
  TICKET_STATUS_VALID,
  decodeTicketState,
  encodeTicketState,
  type TicketStateContractInfo,
} from "@ckb/index";

export function formatWalletError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const low = msg.toLowerCase();
  if (low.includes("duplicate check-in")) return msg;
  if (low.includes("user reject") || low.includes("cancel") || low.includes("denied")) {
    return "Wallet signature rejected.";
  }
  if (low.includes("insufficient") || low.includes("not enough")) {
    return `Insufficient CKB Testnet balance for Cell capacity & fee (${msg}). Fund at https://faucet.nervos.org/.`;
  }
  return msg;
}

async function resolveTicketStateCodeDep(
  client: ccc.Client,
  info: TicketStateContractInfo
): Promise<ccc.CellDepLike> {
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
  return {
    outPoint: { txHash: info.cellDep.outPoint.txHash, index: info.cellDep.outPoint.index },
    depType: "code",
  };
}

/**
 * Mints a standard Spore NFT ticket owned by `attendeeAddress` AND a bound `ticket-state` Cell
 * (status = Valid) in a single atomic CKB Testnet transaction funded and signed by the organiser.
 */
export async function mintEventTicketOnChain(params: {
  signer: ccc.Signer;
  client: ccc.Client;
  contractInfo?: TicketStateContractInfo;
  attendeeAddress: string;
  eventId: string;
  numericEventId: string;
  eventName: string;
  orderId: string;
  onStatus: (status: string) => void;
}): Promise<{
  issuerWallet: string;
  txHash: `0x${string}`;
  sporeId: `0x${string}`;
  stateTypeId: `0x${string}`;
}> {
  const contractInfo = params.contractInfo ?? DEPLOYED_TICKET_STATE_CONTRACT;
  const issuerWallet = await params.signer.getRecommendedAddress();
  if (!issuerWallet.startsWith("ckt1")) {
    throw new Error("Switch wallet to CKB Testnet (ckt1...) before issuing a ticket.");
  }
  const attendeeAddr = params.attendeeAddress.trim();
  if (!attendeeAddr.startsWith("ckt1")) {
    throw new Error("Attendee address must be a CKB Testnet address (ckt1...).");
  }

  params.onStatus("Building Spore NFT + ticket-state transaction...");
  const { script: organizerLock } = await ccc.Address.fromString(issuerWallet, params.client);
  const { script: attendeeLock } = await ccc.Address.fromString(attendeeAddr, params.client);
  const numericEventId = BigInt(params.numericEventId);

  const sporeContent = JSON.stringify({
    app: "Fiber Event Pass",
    eventId: params.eventId,
    eventName: params.eventName,
    orderId: params.orderId,
  });

  // 1. Standard Spore NFT owned directly by the attendee's Lock Script
  const { tx, id: sporeId } = await ccc.spore.createSpore({
    signer: params.signer,
    to: attendeeLock,
    data: {
      contentType: "application/json",
      content: ccc.bytesFrom(sporeContent, "utf8"),
    },
  });

  // 2. Append bound Week 05 `ticket-state` Cell (Type ID = hashTypeId(inputs[0], stateOutputIndex))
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
    eventId: numericEventId,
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

  const codeDep = await resolveTicketStateCodeDep(params.client, contractInfo);
  tx.addCellDeps(codeDep);

  await tx.completeInputsByCapacity(params.signer);
  await tx.completeFeeBy(params.signer);

  params.onStatus("Waiting for UTXO Global Wallet approval (Mint Ticket)...");
  const txHash = await params.signer.sendTransaction(tx);

  return {
    issuerWallet,
    txHash: txHash as `0x${string}`,
    sporeId: sporeId as `0x${string}`,
    stateTypeId: stateTypeId as `0x${string}`,
  };
}

export async function waitForTxCommitted(
  client: ccc.Client,
  txHash: string,
  onStatus: (s: string) => void
): Promise<boolean> {
  onStatus(`Transaction broadcast (${txHash.slice(0, 12)}...). Waiting for Testnet commit...`);
  const res = await client.waitTransaction(txHash, 0, 180_000, 3_000);
  return Boolean(res && res.status === "committed");
}

/**
 * Optional on-chain check-in using Week 05 `ticket-state` contract (`Valid -> Used`).
 * Requires organiser wallet signature and includes the live Spore Cell as a CellDep.
 */
export async function executeOnchainTicketCheckin(params: {
  signer: ccc.Signer;
  client: ccc.Client;
  sporeId: string;
  stateTypeId: string;
  contractInfo?: TicketStateContractInfo;
  onStatus: (s: string) => void;
}): Promise<`0x${string}`> {
  const contractInfo = params.contractInfo ?? DEPLOYED_TICKET_STATE_CONTRACT;
  const addr = await params.signer.getRecommendedAddress();
  if (!addr.startsWith("ckt1")) {
    throw new Error("Switch wallet to CKB Testnet (ckt1...).");
  }

  params.onStatus("Locating live Spore and ticket-state Cells on Testnet...");
  const foundSpore = await ccc.spore.findSpore(params.client, params.sporeId);
  if (!foundSpore) {
    throw new Error("Bound Spore Cell not found live on CKB Testnet.");
  }

  const stateScript = ccc.Script.from({
    codeHash: contractInfo.codeHash,
    hashType: contractInfo.hashType,
    args: params.stateTypeId,
  });
  const res = await params.client.findCellsPaged(
    { script: stateScript, scriptType: "type", scriptSearchMode: "exact" },
    "desc",
    1
  );
  const liveState = res.cells[0];
  if (!liveState || !liveState.cellOutput.type) {
    throw new Error("Live ticket-state Cell not found on CKB Testnet.");
  }

  const decoded = decodeTicketState(liveState.outputData);
  if (decoded.status === TICKET_STATUS_USED) {
    throw new Error("Duplicate check-in rejected: on-chain ticket-state is already Used.");
  }

  const nextData = encodeTicketState({
    sporeId: decoded.sporeId,
    organizerLockHash: decoded.organizerLockHash,
    eventId: decoded.eventId,
    status: TICKET_STATUS_USED,
  });

  const codeDep = await resolveTicketStateCodeDep(params.client, contractInfo);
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
  tx.addCellDeps(codeDep, { outPoint: foundSpore.cell.outPoint, depType: "code" });

  await tx.completeInputsByCapacity(params.signer);
  await tx.completeFeeBy(params.signer);

  params.onStatus("Waiting for organiser wallet approval (On-chain Check-in: Valid -> Used)...");
  const txHash = await params.signer.sendTransaction(tx);
  const committed = await waitForTxCommitted(params.client, txHash, params.onStatus);
  if (!committed) {
    throw new Error("On-chain check-in transaction did not commit before timeout.");
  }
  return txHash as `0x${string}`;
}
