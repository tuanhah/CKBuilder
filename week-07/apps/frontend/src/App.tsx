import { useCallback, useEffect, useState } from "react";
import { ccc } from "@ckb-ccc/connector-react";
import type {
  CheckinRecord,
  EventRecord,
  MerchantOrderRecord,
  RevenueSummary,
  SystemHealthResponse,
  TicketOrderRecord,
  TicketRecord,
  UserRole,
} from "@shared/types";
import { AttendeeSection, type AttendeeTab } from "./components/AttendeeSection";
import { MerchantSection, type MerchantTab } from "./components/MerchantSection";
import { OrganiserSection, type OrganiserTab } from "./components/OrganiserSection";
import { OverviewPanel } from "./components/OverviewPanel";
import { TopNav } from "./components/TopNav";
import { api } from "./services/api";

export default function App() {
  const { open, disconnect, wallet, signerInfo, client } = ccc.useCcc();

  const [role, setRole] = useState<UserRole>("organiser");
  const [organiserTab, setOrganiserTab] = useState<OrganiserTab>("overview");
  const [attendeeTab, setAttendeeTab] = useState<AttendeeTab>("browse");
  const [merchantTab, setMerchantTab] = useState<MerchantTab>("create");

  const [walletAddress, setWalletAddress] = useState("");
  const [walletBalance, setWalletBalance] = useState("0");
  const [isTestnet, setIsTestnet] = useState(true);

  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [orders, setOrders] = useState<TicketOrderRecord[]>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [checkins, setCheckins] = useState<CheckinRecord[]>([]);
  const [merchantOrders, setMerchantOrders] = useState<MerchantOrderRecord[]>([]);
  const [revenue, setRevenue] = useState<RevenueSummary | null>(null);

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!signerInfo) {
      setWalletAddress("");
      setWalletBalance("0");
      setIsTestnet(true);
      return;
    }
    let active = true;
    (async () => {
      try {
        const addr = await signerInfo.signer.getRecommendedAddress();
        const bal = await signerInfo.signer.getBalance();
        if (!active) return;
        setWalletAddress(addr);
        setWalletBalance(ccc.fixedPointToString(bal));
        setIsTestnet(addr.startsWith("ckt1"));
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      active = false;
    };
  }, [signerInfo]);

  const refreshAll = useCallback(async () => {
    try {
      const [h, evRes, ordRes, tktRes] = await Promise.all([
        api.getHealth(role),
        api.listEvents(role, role === "attendee"),
        api.listOrders(role),
        api.listTickets(role),
      ]);
      setHealth(h);
      setEvents(evRes.events);
      setOrders(ordRes.orders);
      setTickets(tktRes.tickets);

      if (role === "organiser") {
        const [chkRes, revRes] = await Promise.all([
          api.listCheckins("organiser"),
          api.getRevenue("organiser"),
        ]);
        setCheckins(chkRes.checkins);
        setRevenue(revRes.revenue);
      } else if (role === "merchant") {
        const [mRes, revRes] = await Promise.all([
          api.listMerchantOrders("merchant"),
          api.getRevenue("merchant"),
        ]);
        setMerchantOrders(mRes.orders);
        setRevenue(revRes.revenue);
      }
    } catch (err) {
      setError(`Backend unreachable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [role]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  function handleRoleChange(next: UserRole) {
    setRole(next);
    setNotice("");
    setError("");
  }

  return (
    <div className="app-shell">
      <TopNav
        health={health}
        role={role}
        onRoleChange={handleRoleChange}
        walletAddress={walletAddress}
        walletBalance={walletBalance}
        walletName={wallet?.name ?? ""}
        isTestnet={isTestnet}
        onConnectWallet={open}
        onDisconnectWallet={disconnect}
        onRefreshHealth={() => void refreshAll()}
      />

      <div className="workspace">
        <aside className="sidebar">
          {role === "organiser" && (
            <>
              <div className="sidebar-label">Organiser (Demo)</div>
              {(
                [
                  ["overview", "Overview"],
                  ["events", "Events"],
                  ["orders", "Orders"],
                  ["tickets", "Tickets"],
                  ["checkin", "Check-in"],
                  ["revenue", "Revenue"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  className={`nav-btn ${organiserTab === id ? "active" : ""}`}
                  onClick={() => setOrganiserTab(id)}
                >
                  {label}
                </button>
              ))}
            </>
          )}

          {role === "attendee" && (
            <>
              <div className="sidebar-label">Attendee (Demo)</div>
              {(
                [
                  ["browse", "Browse Events"],
                  ["checkout", "Checkout"],
                  ["tickets", "My Tickets"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  className={`nav-btn ${attendeeTab === id ? "active" : ""}`}
                  onClick={() => setAttendeeTab(id)}
                >
                  {label}
                </button>
              ))}
            </>
          )}

          {role === "merchant" && (
            <>
              <div className="sidebar-label">Merchant (Demo)</div>
              {(
                [
                  ["create", "Create Payment"],
                  ["orders", "Merchant Orders"],
                  ["revenue", "Revenue"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  className={`nav-btn ${merchantTab === id ? "active" : ""}`}
                  onClick={() => setMerchantTab(id)}
                >
                  {label}
                </button>
              ))}
            </>
          )}
        </aside>

        <main className="main-content">
          {error && (
            <div className="banner-err" role="alert">
              {error}
            </div>
          )}
          {notice && <div className="banner-ok">{notice}</div>}

          {role === "organiser" && organiserTab === "overview" && (
            <OverviewPanel
              health={health}
              revenue={revenue}
              counts={{
                events: events.length,
                orders: orders.length,
                tickets: tickets.length,
                checkins: checkins.length,
              }}
              onRefresh={() => void refreshAll()}
            />
          )}

          {role === "organiser" && organiserTab !== "overview" && (
            <OrganiserSection
              tab={organiserTab}
              events={events}
              orders={orders}
              tickets={tickets}
              checkins={checkins}
              revenue={revenue}
              signer={signerInfo?.signer}
              client={client}
              walletAddress={walletAddress}
              onRefreshAll={refreshAll}
              onNotice={setNotice}
              onError={setError}
            />
          )}

          {role === "attendee" && (
            <AttendeeSection
              tab={attendeeTab}
              events={events}
              orders={orders}
              tickets={tickets}
              signer={signerInfo?.signer}
              walletAddress={walletAddress}
              onSelectTab={setAttendeeTab}
              onRefreshAll={refreshAll}
              onNotice={setNotice}
              onError={setError}
            />
          )}

          {role === "merchant" && (
            <MerchantSection
              tab={merchantTab}
              events={events}
              merchantOrders={merchantOrders}
              revenue={revenue}
              onRefreshAll={refreshAll}
              onNotice={setNotice}
              onError={setError}
            />
          )}
        </main>
      </div>
    </div>
  );
}
