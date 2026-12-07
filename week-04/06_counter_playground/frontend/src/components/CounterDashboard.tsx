import type { ContractInfo, CounterCellState, CounterTxRecord } from "../types/counter";
import { TESTNET_EXPLORER, U64_MAX } from "../services/counterService";

interface CounterDashboardProps {
  contractInfo: ContractInfo | null;
  counterCell: CounterCellState | null;
  lastTx: CounterTxRecord | null;
  txStatus: string;
  canTransact: boolean;
  isBusy: boolean;
  pendingAction: string | null;
  onInitialize: () => void;
  onIncrement: () => void;
  onRefresh: () => void;
}

export function CounterDashboard({
  contractInfo,
  counterCell,
  lastTx,
  txStatus,
  canTransact,
  isBusy,
  pendingAction,
  onInitialize,
  onIncrement,
  onRefresh,
}: CounterDashboardProps) {
  const isContractReady =
    contractInfo?.deploymentStatus === "committed" && Boolean(contractInfo.cellDep);
  const atMax = counterCell ? counterCell.value >= U64_MAX : false;

  return (
    <section className="section">
      <div className="section-head">
        <h2>Counter</h2>
        <span className="status-text">{txStatus}</span>
      </div>

      <div className="counter-display">
        <div>
          <div className="muted">On-chain value</div>
          <div className="counter-number">
            {counterCell ? counterCell.value.toString() : "—"}
          </div>
        </div>

        <div className="button-row">
          <button
            className="btn btn-primary"
            disabled={!canTransact || !isContractReady || isBusy}
            onClick={onInitialize}
          >
            {pendingAction === "initialize" ? "Initializing..." : "Initialize (0)"}
          </button>
          <button
            className="btn btn-primary"
            disabled={!canTransact || !isContractReady || !counterCell || atMax || isBusy}
            onClick={onIncrement}
          >
            {pendingAction === "increment" ? "Incrementing..." : "Increment (+1)"}
          </button>
          <button className="btn" disabled={isBusy} onClick={onRefresh}>
            {pendingAction === "refresh" ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      <table className="kv-table">
        <tbody>
          <tr>
            <td className="kv-key">Cell OutPoint</td>
            <td>
              {counterCell ? (
                <a
                  className="mono link"
                  href={`${TESTNET_EXPLORER}/transaction/${counterCell.outPoint.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {counterCell.outPoint.txHash}:{counterCell.outPoint.index}
                </a>
              ) : (
                "—"
              )}
            </td>
          </tr>
          <tr>
            <td className="kv-key">Code Hash</td>
            <td className="mono">{counterCell?.codeHash ?? contractInfo?.codeHash ?? "—"}</td>
          </tr>
          <tr>
            <td className="kv-key">Hash Type</td>
            <td className="mono">{counterCell?.hashType ?? contractInfo?.hashType ?? "data2"}</td>
          </tr>
          <tr>
            <td className="kv-key">Script Args</td>
            <td className="mono">{counterCell?.args ?? "—"}</td>
          </tr>
          <tr>
            <td className="kv-key">Capacity</td>
            <td>{counterCell ? `${counterCell.capacityCkb} CKB` : "—"}</td>
          </tr>
          <tr>
            <td className="kv-key">Raw Data</td>
            <td className="mono">{counterCell?.rawDataHex ?? "—"}</td>
          </tr>
          <tr>
            <td className="kv-key">Last Tx</td>
            <td>
              {lastTx ? (
                <a
                  className="mono link"
                  href={`${TESTNET_EXPLORER}/transaction/${lastTx.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {lastTx.txHash}
                </a>
              ) : (
                "—"
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
