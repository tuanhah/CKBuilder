import type { ContractInfo } from "../types/counter";
import { TESTNET_EXPLORER } from "../services/counterService";

interface ContractPanelProps {
  contractInfo: ContractInfo | null;
  codeCellLive: boolean;
  canTransact: boolean;
  isBusy: boolean;
  onDeploy: () => void;
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2) + "\n"], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ContractPanel({
  contractInfo,
  codeCellLive,
  canTransact,
  isBusy,
  onDeploy,
}: ContractPanelProps) {
  if (!contractInfo) {
    return (
      <section className="section">
        <h2>Contract</h2>
        <p className="muted">Loading contract info...</p>
      </section>
    );
  }

  const isDeployed = contractInfo.deploymentStatus === "committed" && Boolean(contractInfo.txHash);

  return (
    <section className="section">
      <div className="section-head">
        <h2>Contract</h2>
        <span className={`status-text ${isDeployed ? "status-ok" : "status-warn"}`}>
          {isDeployed ? (codeCellLive ? "Live on Testnet" : "Deployed") : "Not deployed"}
        </span>
      </div>

      <table className="kv-table">
        <tbody>
          <tr>
            <td className="kv-key">Binary</td>
            <td>
              counter-type ({contractInfo.binarySizeBytes.toLocaleString()} bytes)
            </td>
          </tr>
          <tr>
            <td className="kv-key">Code Hash</td>
            <td className="mono">{contractInfo.codeHash}</td>
          </tr>
          <tr>
            <td className="kv-key">Hash Type</td>
            <td className="mono">{contractInfo.hashType}</td>
          </tr>
          {isDeployed && contractInfo.outPoint && (
            <>
              <tr>
                <td className="kv-key">Code OutPoint</td>
                <td>
                  <a
                    className="mono link"
                    href={`${TESTNET_EXPLORER}/transaction/${contractInfo.outPoint.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {contractInfo.outPoint.txHash}:{contractInfo.outPoint.index}
                  </a>
                </td>
              </tr>
              <tr>
                <td className="kv-key">Capacity</td>
                <td>{contractInfo.occupiedCapacityCkb ?? "—"} CKB</td>
              </tr>
            </>
          )}
        </tbody>
      </table>

      <div className="button-row">
        {!isDeployed ? (
          <button
            className="btn btn-primary"
            disabled={!canTransact || isBusy}
            onClick={onDeploy}
          >
            {isBusy ? "Deploying..." : "Deploy Contract"}
          </button>
        ) : (
          <button
            className="btn btn-sm"
            onClick={() => downloadJson("contract-info.json", contractInfo)}
          >
            Export contract-info.json
          </button>
        )}
      </div>
    </section>
  );
}
