// Deployed Week 05 ticket-state Type Script metadata on CKB Testnet.
export interface TicketStateContractInfo {
  network: "CKB Testnet";
  contractName: "ticket-state";
  deploymentStatus: "committed";
  txHash: `0x${string}`;
  outPoint: { txHash: `0x${string}`; index: `0x${string}` };
  codeHash: `0x${string}`;
  hashType: "type";
  typeIdArgs: `0x${string}`;
  cellDep: { outPoint: { txHash: `0x${string}`; index: `0x${string}` }; depType: "code" };
  binarySizeBytes: number;
  binarySha256: string;
  occupiedCapacityCkb: string;
}

export const DEPLOYED_TICKET_STATE_CONTRACT: TicketStateContractInfo = {
  network: "CKB Testnet",
  contractName: "ticket-state",
  deploymentStatus: "committed",
  txHash: "0x988de9a06916157bf0740e8c2de37947ab8c54647ddae5b8aa56dd21c5a84a40",
  outPoint: {
    txHash: "0x988de9a06916157bf0740e8c2de37947ab8c54647ddae5b8aa56dd21c5a84a40",
    index: "0x0",
  },
  codeHash: "0x34cb696634719fcbc251479bbc47ab850676545b3be8fad985327cd255cb45eb",
  hashType: "type",
  typeIdArgs: "0x8f1d8f3abd1254b5920c5a8cd26a28b461f8044e6a15caba644be21605f0e548",
  cellDep: {
    outPoint: {
      txHash: "0x988de9a06916157bf0740e8c2de37947ab8c54647ddae5b8aa56dd21c5a84a40",
      index: "0x0",
    },
    depType: "code",
  },
  binarySizeBytes: 29520,
  binarySha256: "660D1068FF12A8E20FF899F23F4B37E16BB2F3C8A9463AF29117FFDB2A14478D",
  occupiedCapacityCkb: "29646",
};

export const CKB_TESTNET_EXPLORER = "https://pudge.explorer.nervos.org";
