import { ccc } from "@ckb-ccc/core";
import { findSpore } from "@ckb-ccc/spore";
import { DEPLOYED_TICKET_STATE_CONTRACT } from "./contractInfo.js";
import { decodeTicketState, ticketStatusLabel } from "./ticketCodec.js";

export interface OnchainTicketVerification {
  txCommitted: boolean;
  txStatus: string;
  sporeLive: boolean;
  ownerAddress: string | null;
  ownerMatchesExpected: boolean;
  sporeContentText: string | null;
  sporeOutPoint: { txHash: string; index: string } | null;
  stateCellLive: boolean;
  stateStatus: "Valid" | "Used" | "No State Cell";
  stateOutPoint: { txHash: string; index: string } | null;
  organizerLockHash: string | null;
  onchainEventId: string | null;
}

export interface CkbTicketVerifier {
  getTipBlockNumber(): Promise<string>;
  verifyTicketIssuance(params: {
    txHash: string;
    sporeId: string;
    stateTypeId?: string | null;
    expectedOwnerWallet: string;
  }): Promise<OnchainTicketVerification>;
  verifyHolderSignature(params: {
    message: string;
    expectedOwnerWallet: string;
    signature: { signature: string; identity: string; signType: string };
  }): Promise<boolean>;
}

export class TestnetCkbVerifier implements CkbTicketVerifier {
  readonly client: ccc.ClientPublicTestnet;

  constructor(rpcUrl?: string) {
    this.client = rpcUrl
      ? new ccc.ClientPublicTestnet({ url: rpcUrl })
      : new ccc.ClientPublicTestnet();
  }

  async getTipBlockNumber(): Promise<string> {
    const tip = await this.client.getTip();
    return tip.toString();
  }

  async verifyTicketIssuance(params: {
    txHash: string;
    sporeId: string;
    stateTypeId?: string | null;
    expectedOwnerWallet: string;
  }): Promise<OnchainTicketVerification> {
    const txRes = await this.client.getTransaction(params.txHash);
    const txStatus = txRes?.status ?? "unknown";
    const txCommitted = txStatus === "committed";

    const foundSpore = await findSpore(this.client, params.sporeId);
    const sporeLive = Boolean(foundSpore);
    const ownerAddress = foundSpore
      ? ccc.Address.fromScript(foundSpore.cell.cellOutput.lock, this.client).toString()
      : null;
    const sporeContentText = foundSpore
      ? new TextDecoder().decode(ccc.bytesFrom(foundSpore.sporeData.content))
      : null;
    const sporeOutPoint = foundSpore
      ? {
          txHash: foundSpore.cell.outPoint.txHash,
          index: ccc.numToHex(foundSpore.cell.outPoint.index),
        }
      : null;

    let ownerMatchesExpected = false;
    if (ownerAddress && params.expectedOwnerWallet) {
      try {
        const expectedAddr = await ccc.Address.fromString(
          params.expectedOwnerWallet.trim(),
          this.client
        );
        const actualAddr = await ccc.Address.fromString(ownerAddress, this.client);
        ownerMatchesExpected = expectedAddr.script.hash() === actualAddr.script.hash();
      } catch {
        ownerMatchesExpected = ownerAddress === params.expectedOwnerWallet.trim();
      }
    }

    let stateCellLive = false;
    let stateStatus: "Valid" | "Used" | "No State Cell" = "No State Cell";
    let stateOutPoint: { txHash: string; index: string } | null = null;
    let organizerLockHash: string | null = null;
    let onchainEventId: string | null = null;

    if (params.stateTypeId && /^0x[0-9a-fA-F]{64}$/.test(params.stateTypeId)) {
      const stateScript = ccc.Script.from({
        codeHash: DEPLOYED_TICKET_STATE_CONTRACT.codeHash,
        hashType: DEPLOYED_TICKET_STATE_CONTRACT.hashType,
        args: params.stateTypeId,
      });
      const res = await this.client.findCellsPaged(
        { script: stateScript, scriptType: "type", scriptSearchMode: "exact" },
        "desc",
        1
      );
      const cell = res.cells[0];
      if (cell) {
        stateCellLive = true;
        stateOutPoint = {
          txHash: cell.outPoint.txHash,
          index: ccc.numToHex(cell.outPoint.index),
        };
        const decoded = decodeTicketState(cell.outputData);
        const label = ticketStatusLabel(decoded.status);
        stateStatus = label === "Valid" || label === "Used" ? label : "No State Cell";
        organizerLockHash = decoded.organizerLockHash;
        onchainEventId = decoded.eventId.toString();
      }
    }

    return {
      txCommitted,
      txStatus,
      sporeLive,
      ownerAddress,
      ownerMatchesExpected,
      sporeContentText,
      sporeOutPoint,
      stateCellLive,
      stateStatus,
      stateOutPoint,
      organizerLockHash,
      onchainEventId,
    };
  }

  async verifyHolderSignature(params: {
    message: string;
    expectedOwnerWallet: string;
    signature: { signature: string; identity: string; signType: string };
  }): Promise<boolean> {
    const sig = new ccc.Signature(
      params.signature.signature,
      params.signature.identity,
      params.signature.signType as ccc.SignerSignType
    );
    const validSig = await ccc.Signer.verifyMessage(params.message, sig);
    if (!validSig) return false;

    try {
      const expectedAddr = await ccc.Address.fromString(
        params.expectedOwnerWallet.trim(),
        this.client
      );
      // For CkbSecp256k1, identity is the compressed secp256k1 pubkey whose 20-byte CKB hash equals lock.args
      if (sig.signType === ccc.SignerSignType.CkbSecp256k1) {
        const pubkeyHash20 = ccc.hashCkb(sig.identity).slice(0, 42).toLowerCase();
        return expectedAddr.script.args.toLowerCase() === pubkeyHash20;
      }
      // For other CCC wallet types (e.g., JoyID / EVM / BTC), match identity against address or lock args
      return (
        sig.identity.toLowerCase() === params.expectedOwnerWallet.trim().toLowerCase() ||
        expectedAddr.script.args.toLowerCase().includes(sig.identity.toLowerCase().replace(/^0x/, ""))
      );
    } catch {
      return false;
    }
  }
}
