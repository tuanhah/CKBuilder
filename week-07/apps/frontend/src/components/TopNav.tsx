import type { SystemHealthResponse, UserRole } from "@shared/types";

interface TopNavProps {
  health: SystemHealthResponse | null;
  role: UserRole;
  onRoleChange: (role: UserRole) => void;
  walletAddress: string;
  walletBalance: string;
  walletName: string;
  isTestnet: boolean;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
  onRefreshHealth: () => void;
}

export function TopNav(props: TopNavProps) {
  const { health, role, walletAddress, walletBalance, isTestnet } = props;
  const aliceNode = health?.fiber.nodes.find((n) => n.name === health.fiber.payerNode);

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <h1>Fiber Event Pass</h1>
        <span className="pill">CKB Testnet</span>
        <span
          className={`pill ${
            health?.fiber.multiHopReady
              ? "pill-ok"
              : health?.fiber.ok
                ? ""
                : "pill-err"
          }`}
        >
          Fiber:{" "}
          {!health
            ? "Checking..."
            : health.fiber.multiHopReady
              ? `Multi-hop Ready (${aliceNode?.outboundLiquidityCkb ?? "0"} CKB out)`
              : health.fiber.ok
                ? "Online (check channels)"
                : "Offline"}
        </span>
      </div>

      <div className="topbar-meta">
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, margin: 0 }}>
          <span>Role (Demo):</span>
          <select
            value={role}
            onChange={(e) => props.onRoleChange(e.target.value as UserRole)}
            style={{ width: "auto" }}
            aria-label="Demo role selector"
          >
            <option value="organiser">Organiser (Demo)</option>
            <option value="attendee">Attendee (Demo)</option>
            <option value="merchant">Merchant (Demo)</option>
          </select>
        </label>

        {!walletAddress ? (
          <button className="primary" onClick={props.onConnectWallet}>
            Connect Wallet
          </button>
        ) : (
          <div className="row" style={{ margin: 0 }}>
            <span className={`pill ${isTestnet ? "pill-ok" : "pill-err"}`}>
              {props.walletName || "Wallet"}: {walletAddress.slice(0, 10)}...
              {walletAddress.slice(-6)} ({walletBalance} CKB)
            </span>
            <button onClick={props.onDisconnectWallet}>Disconnect</button>
          </div>
        )}

        <button onClick={props.onRefreshHealth}>Refresh</button>
      </div>
    </header>
  );
}
