export interface OutPointJson {
  txHash: string;
  index: string;
}

export interface CellDepJson {
  outPoint: OutPointJson;
  depType: "code" | "depGroup";
}

export interface ContractInfo {
  network: string;
  rpcUrl: string;
  explorerBaseUrl: string;
  contractName: string;
  contractVariant: string;
  deploymentStatus: "pending_deployment" | "committed";
  txHash: string | null;
  outputIndex: number;
  outPoint: OutPointJson | null;
  codeHash: string;
  hashType: "data2";
  cellDep: CellDepJson | null;
  binarySizeBytes: number;
  binarySha256: string;
  occupiedCapacityShannons: string | null;
  occupiedCapacityCkb: string | null;
  deployerAddress: string | null;
  deployedAt: string | null;
}

export interface CounterCellState {
  value: bigint;
  outPoint: OutPointJson;
  codeHash: string;
  hashType: "data2";
  args: string;
  capacityShannons: bigint;
  capacityCkb: string;
  rawDataHex: string;
  isLive: boolean;
}

export type CounterOperation = "deploy" | "initialize" | "increment";

export interface CounterTxRecord {
  operation: CounterOperation;
  previousValue: string | null;
  newValue: string | null;
  txHash: string;
  status: "pending" | "committed" | "rejected";
  timestamp: string;
  consumedOutPoint: OutPointJson | null;
  createdOutPoint: OutPointJson | null;
}

export interface PersistedPlaygroundMeta {
  contractInfo?: ContractInfo;
  counterArgs?: string;
  lastOutPoint?: OutPointJson;
  history?: CounterTxRecord[];
}
