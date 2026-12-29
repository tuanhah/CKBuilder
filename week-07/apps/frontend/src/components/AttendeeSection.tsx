import { useEffect, useState } from "react";
import { ccc } from "@ckb-ccc/connector-react";
import QRCode from "qrcode";
import { CKB_TESTNET_EXPLORER } from "@ckb/index";
import type {
  CheckinQrPayload,
  EventRecord,
  TicketOrderRecord,
  TicketRecord,
} from "@shared/types";
import { api } from "../services/api";

export type AttendeeTab = "browse" | "checkout" | "tickets";

interface AttendeeSectionProps {
  tab: AttendeeTab;
  events: EventRecord[];
  orders: TicketOrderRecord[];
  tickets: TicketRecord[];
  signer: ccc.Signer | undefined;
  walletAddress: string;
  onSelectTab: (tab: AttendeeTab) => void;
  onRefreshAll: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

function formatCountdown(expiresAt: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((expiresAt - nowMs) / 1000));
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

export function AttendeeSection(props: AttendeeSectionProps) {
  const { tab, events, orders, tickets, signer, walletAddress } = props;
  const publishedEvents = events.filter((e) => e.status === "Published");

  const [activeOrder, setActiveOrder] = useState<TicketOrderRecord | null>(null);
  const [invoiceQr, setInvoiceQr] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  // Check-in QR state for My Tickets
  const [selectedTicket, setSelectedTicket] = useState<TicketRecord | null>(null);
  const [checkinPayloadJson, setCheckinPayloadJson] = useState("");
  const [checkinQrUrl, setCheckinQrUrl] = useState("");
  const [checkinExpiresAt, setCheckinExpiresAt] = useState<number | null>(null);
  const [checkinAuthNote, setCheckinAuthNote] = useState("");

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!activeOrder?.payment?.invoice) {
      setInvoiceQr("");
      return;
    }
    void QRCode.toDataURL(activeOrder.payment.invoice, { width: 170, margin: 1 })
      .then(setInvoiceQr)
      .catch(() => setInvoiceQr(""));
  }, [activeOrder?.payment?.invoice]);

  useEffect(() => {
    if (!checkinPayloadJson) {
      setCheckinQrUrl("");
      return;
    }
    void QRCode.toDataURL(checkinPayloadJson, { width: 190, margin: 1 })
      .then(setCheckinQrUrl)
      .catch(() => setCheckinQrUrl(""));
  }, [checkinPayloadJson]);

  async function handleStartCheckout(ev: EventRecord) {
    if (busy) return;
    if (!walletAddress) {
      props.onError("Connect your CKB Testnet wallet (UTXO Global) first so the ticket can be bound to your address.");
      return;
    }
    props.onError("");
    props.onNotice("");
    setBusy(true);
    try {
      const res = await api.createOrder("attendee", {
        eventId: ev.id,
        attendeeWallet: walletAddress,
      });
      setActiveOrder(res.order);
      props.onSelectTab("checkout");
      props.onNotice(
        `Reserved 1 ticket for ${ev.name} (Order ${res.order.id}). Complete the Fiber payment below.`
      );
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handlePayWithFiberNode() {
    if (!activeOrder || busy) return;
    props.onError("");
    props.onNotice("");
    setBusy(true);
    try {
      const res = await api.payOrderWithTestnetNode("attendee", activeOrder.id);
      setActiveOrder(res.order);
      if (res.order.status === "Paid") {
        props.onNotice(
          `Payment verified by receiver node (fee ${res.paymentResult.feeCkb} CKB). Order ${res.order.id} is Paid and queued for on-chain ticket issuance.`
        );
      } else {
        props.onError(
          `Payment status: ${res.paymentResult.status}${res.paymentResult.failedError ? ` (${res.paymentResult.failedError})` : ""}`
        );
      }
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifySettlement() {
    if (!activeOrder || busy) return;
    props.onError("");
    setBusy(true);
    try {
      const res = await api.verifyOrder("attendee", activeOrder.id);
      setActiveOrder(res.order);
      props.onNotice(`Verified order ${res.order.id}: status = ${res.order.status}`);
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateCheckinQr(ticket: TicketRecord) {
    if (busy) return;
    props.onError("");
    props.onNotice("");
    setBusy(true);
    try {
      const res = await api.createCheckinChallenge(
        "attendee",
        ticket.id,
        walletAddress || undefined
      );
      const payload: CheckinQrPayload = { ...res.qrPayload };
      let authNote = "Short-lived server HMAC challenge (wallet signature skipped).";

      if (signer && walletAddress === ticket.ownerWallet) {
        try {
          const sig = await signer.signMessage(res.challenge.message);
          payload.signature = {
            signature: sig.signature,
            identity: sig.identity,
            signType: sig.signType,
          };
          authNote = `Signed by connected holder wallet (${sig.signType}).`;
        } catch (sigErr) {
          authNote = `Wallet signMessage skipped (${sigErr instanceof Error ? sigErr.message : "cancelled"}); using short-lived server HMAC challenge.`;
        }
      }

      setSelectedTicket(ticket);
      setCheckinPayloadJson(JSON.stringify(payload));
      setCheckinExpiresAt(res.challenge.expiresAt);
      setCheckinAuthNote(authNote);
      props.onNotice(`Generated short-lived check-in QR for ticket ${ticket.id}.`);
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (tab === "browse") {
    return (
      <div className="card">
        <h2>Published Events ({publishedEvents.length})</h2>
        {!walletAddress && (
          <div className="banner-note">
            Connect your CKB Testnet wallet (UTXO Global) in the top bar before purchasing a ticket.
            Your CKB wallet identifies ticket ownership; Fiber payments use the Testnet Fiber node.
          </div>
        )}
        {publishedEvents.length === 0 ? (
          <div className="muted">
            No published events yet. Switch to Organiser (Demo) to create and publish an event.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Location &amp; Date</th>
                <th>Price</th>
                <th>Availability</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {publishedEvents.map((ev) => (
                <tr key={ev.id}>
                  <td>
                    <strong>{ev.name}</strong>
                    <div className="muted">{ev.description}</div>
                  </td>
                  <td>
                    {ev.location}
                    <div className="muted">{new Date(ev.startTime).toLocaleString()}</div>
                  </td>
                  <td>
                    <strong>{ev.priceCkb} CKB</strong>
                  </td>
                  <td>
                    {ev.availableTickets} / {ev.totalTickets} remaining
                  </td>
                  <td>
                    <button
                      className="primary"
                      onClick={() => void handleStartCheckout(ev)}
                      disabled={busy || ev.availableTickets <= 0 || !walletAddress}
                    >
                      {ev.availableTickets <= 0 ? "Sold Out" : "Reserve & Buy Ticket"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    );
  }

  if (tab === "checkout") {
    return (
      <div>
        <div className="card">
          <h2>Attendee Ticket Checkout</h2>
          <div className="banner-note">
            <strong>Wallet vs. Fiber distinction:</strong> UTXO Global Wallet identifies your CKB
            Layer 1 address for receiving the digital ticket, but standard CKB browser wallets do
            not natively pay Fiber invoices. Clicking <strong>Pay with Testnet Fiber Node</strong>{" "}
            sends the payment through the controlled local Alice → Bob → Charlie Testnet Fiber
            route.
          </div>

          {!activeOrder ? (
            <div className="muted">
              Select a published event from Browse Events or pick an existing order below.
            </div>
          ) : (
            <div>
              <div className="grid-2" style={{ marginBottom: 10 }}>
                <div>
                  <strong>Order ID:</strong> <span className="mono">{activeOrder.id}</span>
                </div>
                <div>
                  <strong>Status:</strong>{" "}
                  <span className={activeOrder.status === "Paid" ? "status-ok" : ""}>
                    {activeOrder.status}
                  </span>
                </div>
                <div>
                  <strong>Event:</strong> {activeOrder.eventName ?? activeOrder.eventId}
                </div>
                <div>
                  <strong>Amount:</strong> {activeOrder.amountCkb} CKB ({activeOrder.currency})
                </div>
                <div>
                  <strong>Attendee Wallet:</strong>{" "}
                  <span className="mono">{activeOrder.attendeeWallet}</span>
                </div>
                <div>
                  <strong>Expires in:</strong>{" "}
                  {activeOrder.status === "Paid"
                    ? "Settled"
                    : formatCountdown(activeOrder.expiresAt, nowMs)}
                </div>
              </div>

              {activeOrder.payment && (
                <div style={{ marginTop: 8 }}>
                  <div>
                    <strong>Payment Hash:</strong>{" "}
                    <span className="mono">{activeOrder.payment.paymentHash}</span>
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <strong>Fiber Invoice:</strong>
                    <div className="mono" style={{ border: "1px solid #e0e0e0", padding: 8, marginTop: 4 }}>
                      {activeOrder.payment.invoice}
                    </div>
                  </div>
                  {invoiceQr && (
                    <div className="qr-wrap">
                      <img src={invoiceQr} alt="Fiber Invoice QR" width={170} height={170} />
                    </div>
                  )}
                </div>
              )}

              <div className="row" style={{ marginTop: 10 }}>
                <button
                  className="primary"
                  onClick={() => void handlePayWithFiberNode()}
                  disabled={busy || activeOrder.status !== "Pending"}
                >
                  Pay with Testnet Fiber Node
                </button>
                <button onClick={() => void handleVerifySettlement()} disabled={busy}>
                  Verify Settlement
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="card">
          <h3>Recent Ticket Orders ({orders.length})</h3>
          {orders.length === 0 ? (
            <div className="muted">No orders yet.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Event</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Ticket</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="mono">{ord.id}</td>
                    <td>{ord.eventName ?? ord.eventId}</td>
                    <td>{ord.amountCkb} CKB</td>
                    <td className={ord.status === "Paid" ? "status-ok" : ""}>{ord.status}</td>
                    <td>{ord.ticket?.issuanceStatus ?? ord.issuanceJob?.status ?? "—"}</td>
                    <td>
                      <button onClick={() => setActiveOrder(ord)}>Select</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  // My Tickets tab
  const myTickets = walletAddress
    ? tickets.filter((t) => t.ownerWallet === walletAddress)
    : tickets;

  return (
    <div>
      <div className="card">
        <h2>My Digital Tickets ({myTickets.length})</h2>
        {myTickets.length === 0 ? (
          <div className="muted">
            No issued digital tickets found
            {walletAddress ? " for the connected wallet" : ""}. After paying an order, switch to
            Organiser (Demo) → Tickets to issue the on-chain Spore ticket.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Ticket &amp; Event</th>
                <th>On-chain Spore / Tx</th>
                <th>Owner</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {myTickets.map((t) => (
                <tr key={t.id}>
                  <td>
                    <strong>{t.eventName ?? t.eventId}</strong>
                    <div className="mono muted">{t.id}</div>
                    <div className="muted">{t.eventLocation}</div>
                  </td>
                  <td className="mono">
                    <div>Spore: {t.sporeId ? `${t.sporeId.slice(0, 16)}...` : "Pending"}</div>
                    {t.mintTxHash && (
                      <div>
                        Tx:{" "}
                        <a
                          href={`${CKB_TESTNET_EXPLORER}/transaction/${t.mintTxHash}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t.mintTxHash.slice(0, 14)}...
                        </a>
                      </div>
                    )}
                  </td>
                  <td className="mono">
                    {t.ownerWallet.slice(0, 12)}...{t.ownerWallet.slice(-8)}
                  </td>
                  <td className={t.checkedIn ? "" : "status-ok"}>
                    {!t.onchainVerified
                      ? t.issuanceStatus
                      : t.checkedIn
                        ? "Used / Checked In"
                        : "Valid (Verified On-chain)"}
                  </td>
                  <td>
                    <button
                      className="primary"
                      onClick={() => void handleGenerateCheckinQr(t)}
                      disabled={busy || !t.onchainVerified || t.checkedIn}
                    >
                      Generate Check-in QR
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selectedTicket && checkinPayloadJson && (
        <div className="card">
          <h2>Check-in QR Pass — {selectedTicket.id}</h2>
          <div className="muted" style={{ marginBottom: 8 }}>
            {checkinAuthNote}{" "}
            {checkinExpiresAt && (
              <strong>Expires in: {formatCountdown(checkinExpiresAt, nowMs)}</strong>
            )}
          </div>
          {checkinQrUrl && (
            <div className="qr-wrap">
              <img src={checkinQrUrl} alt="Check-in QR" width={190} height={190} />
            </div>
          )}
          <div>
            <label htmlFor="chkCopy">QR Payload (paste into Organiser Check-in Scanner)</label>
            <textarea id="chkCopy" rows={4} readOnly value={checkinPayloadJson} />
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <button
              onClick={() => {
                void navigator.clipboard.writeText(checkinPayloadJson);
                props.onNotice("Copied check-in QR payload to clipboard.");
              }}
            >
              Copy QR Payload
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
