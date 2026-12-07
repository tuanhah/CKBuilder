interface WalletBarProps {
  isConnected: boolean;
  walletName: string | null;
  address: string;
  balance: string;
  isTestnet: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}

export function WalletBar({
  isConnected,
  walletName,
  address,
  balance,
  isTestnet,
  onConnect,
  onDisconnect,
}: WalletBarProps) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>Wallet</h2>
        <span
          className={`status-text ${
            !isConnected ? "" : isTestnet ? "status-ok" : "status-err"
          }`}
        >
          {!isConnected
            ? "Not connected"
            : isTestnet
              ? `${walletName ?? "Connected"} · Testnet`
              : "Wrong network (switch to Testnet)"}
        </span>
      </div>

      {!isConnected ? (
        <div className="wallet-row">
          <p className="muted">Connect a CKB Testnet wallet to sign transactions.</p>
          <button className="btn btn-primary" onClick={onConnect}>
            Connect Wallet
          </button>
        </div>
      ) : (
        <div className="wallet-row">
          <div className="wallet-info">
            <code className="mono">{address || "Loading..."}</code>
            <span className="muted">
              Balance: <strong>{balance} CKB</strong>
            </span>
          </div>
          <button className="btn" onClick={onDisconnect}>
            Disconnect
          </button>
        </div>
      )}

      {isConnected && !isTestnet && (
        <div className="error-box">
          Address does not start with <code>ckt1</code>. Switch your wallet to CKB Testnet.
        </div>
      )}
    </section>
  );
}
