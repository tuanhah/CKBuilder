import type { ContractInfo, CounterTxRecord } from "../types/counter";
import { TESTNET_EXPLORER } from "../services/counterService";

interface TransactionHistoryProps {
  history: CounterTxRecord[];
  contractInfo: ContractInfo | null;
  counterArgs: string;
}

function downloadTransactionsJson(
  history: CounterTxRecord[],
  contractInfo: ContractInfo | null,
  counterArgs: string
) {
  const payload = {
    network: "CKB Testnet",
    explorerBaseUrl: TESTNET_EXPLORER,
    status: history.length > 0 ? "recorded" : "pending_testnet_execution",
    counterArgs: counterArgs || null,
    deploymentTxHash: contractInfo?.txHash ?? null,
    transactions: [...history].reverse(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2) + "\n"], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "transactions.json";
  a.click();
  URL.revokeObjectURL(url);
}

export function TransactionHistory({
  history,
  contractInfo,
  counterArgs,
}: TransactionHistoryProps) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>Transactions ({history.length})</h2>
        {history.length > 0 && (
          <button
            className="btn btn-sm"
            onClick={() => downloadTransactionsJson(history, contractInfo, counterArgs)}
          >
            Export transactions.json
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <p className="muted">No transactions yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="tx-table">
            <thead>
              <tr>
                <th>Action</th>
                <th>Value</th>
                <th>Status</th>
                <th>Tx Hash</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {history.map((item) => (
                <tr key={item.txHash}>
                  <td className="op-cell">{item.operation}</td>
                  <td className="mono">
                    {item.operation === "deploy"
                      ? "Code Cell"
                      : `${item.previousValue ?? "—"} -> ${item.newValue ?? "—"}`}
                  </td>
                  <td
                    className={
                      item.status === "committed"
                        ? "status-ok"
                        : item.status === "rejected"
                          ? "status-err"
                          : "status-warn"
                    }
                  >
                    {item.status}
                  </td>
                  <td>
                    <a
                      className="mono link"
                      href={`${TESTNET_EXPLORER}/transaction/${item.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {item.txHash.slice(0, 12)}...{item.txHash.slice(-8)}
                    </a>
                  </td>
                  <td className="muted">
                    {new Date(item.timestamp).toLocaleTimeString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
