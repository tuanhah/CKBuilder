import { CKB_TESTNET_EXPLORER } from "@ckb/index";
import type { RevenueSummary, SystemHealthResponse } from "@shared/types";

interface OverviewPanelProps {
  health: SystemHealthResponse | null;
  revenue: RevenueSummary | null;
  counts: { events: number; orders: number; tickets: number; checkins: number };
  onRefresh: () => void;
}

export function OverviewPanel({ health, revenue, counts, onRefresh }: OverviewPanelProps) {
  return (
    <div>
      <div className="card">
        <div className="row-between">
          <h2>System Overview</h2>
          <button onClick={onRefresh}>Refresh Status</button>
        </div>
        <div className="banner-note">
          Local MVP on CKB Testnet. Role switching in the top bar uses local demo identities
          (not production authentication), while server-side routes enforce role permissions.
        </div>

        <div className="grid-3">
          <div className="stat-box">
            <div className="stat-label">Backend &amp; SQLite</div>
            <div className="stat-value">
              <span className={health?.database.ok ? "status-ok" : "status-err"}>
                {health ? (health.database.ok ? "Online" : "Error") : "Loading..."}
              </span>
            </div>
            <div className="muted">
              {health
                ? `${health.backend.host}:${health.backend.port} | Migrations: ${health.database.migrationsApplied.join(", ") || "none"}`
                : "Checking..."}
            </div>
          </div>

          <div className="stat-box">
            <div className="stat-label">CKB Testnet (Pudge)</div>
            <div className="stat-value">
              <span className={health?.ckb.ok ? "status-ok" : "status-err"}>
                {health ? (health.ckb.ok ? `Block #${health.ckb.tipBlockNumber}` : "Unreachable") : "Loading..."}
              </span>
            </div>
            <div className="muted">
              {health?.ckb.error ? health.ckb.error : health?.ckb.rpcUrl ?? ""}
            </div>
          </div>

          <div className="stat-box">
            <div className="stat-label">Fiber Multi-hop Topology</div>
            <div className="stat-value">
              <span className={health?.fiber.multiHopReady ? "status-ok" : "status-err"}>
                {health
                  ? health.fiber.multiHopReady
                    ? "Ready"
                    : health.fiber.ok
                      ? "Partial"
                      : "Offline"
                  : "Loading..."}
              </span>
            </div>
            <div className="muted">
              {health
                ? `Payer: ${health.fiber.payerNode} -> Receiver: ${health.fiber.receiverNode}`
                : ""}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Fiber Network Nodes</h2>
        {!health ? (
          <div className="muted">Loading Fiber node status...</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Node</th>
                <th>Status</th>
                <th>Version</th>
                <th>Pubkey</th>
                <th>Peers</th>
                <th>Channels (Ready)</th>
                <th>Outbound Liquidity</th>
              </tr>
            </thead>
            <tbody>
              {health.fiber.nodes.map((n) => (
                <tr key={n.name}>
                  <td>
                    <strong>{n.name}</strong>
                  </td>
                  <td className={n.online ? "status-ok" : "status-err"}>
                    {n.online ? "ONLINE" : "OFFLINE"}
                  </td>
                  <td>{n.version ?? "—"}</td>
                  <td className="mono">{n.pubkey ? `${n.pubkey.slice(0, 16)}...` : "—"}</td>
                  <td>{n.peersCount ?? "—"}</td>
                  <td>
                    {n.online ? `${n.channelsCount ?? 0} (${n.readyChannelsCount ?? 0})` : "—"}
                  </td>
                  <td>
                    {n.online ? `${n.outboundLiquidityCkb ?? "0"} CKB` : n.error ?? "Offline"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Application State &amp; Contract</h2>
        <div className="grid-3" style={{ marginBottom: 12 }}>
          <div className="stat-box">
            <div className="stat-label">Events / Ticket Orders</div>
            <div className="stat-value">
              {counts.events} / {counts.orders}
            </div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Issued Tickets / Check-ins</div>
            <div className="stat-value">
              {counts.tickets} / {counts.checkins}
            </div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Confirmed Revenue (Tickets / Merchant)</div>
            <div className="stat-value">
              {revenue ? `${revenue.ticketRevenueCkb} / ${revenue.merchantRevenueCkb} CKB` : "—"}
            </div>
          </div>
        </div>

        <div className="muted">
          <strong>Reused Week 05 Contract (`ticket-state`):</strong>{" "}
          <span className="mono">
            {health?.ckb.ticketStateContractCodeHash ??
              "0x34cb696634719fcbc251479bbc47ab850676545b3be8fad985327cd255cb45eb"}
          </span>{" "}
          (
          <a
            href={`${CKB_TESTNET_EXPLORER}/transaction/0x988de9a06916157bf0740e8c2de37947ab8c54647ddae5b8aa56dd21c5a84a40`}
            target="_blank"
            rel="noreferrer"
          >
            Testnet Explorer
          </a>
          )
        </div>
      </div>
    </div>
  );
}
