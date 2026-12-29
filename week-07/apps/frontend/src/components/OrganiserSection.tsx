import { useEffect, useRef, useState } from "react";
import { ccc } from "@ckb-ccc/connector-react";
import jsQR from "jsqr";
import { CKB_TESTNET_EXPLORER, type OnchainTicketVerification } from "@ckb/index";
import type {
  CheckinRecord,
  EventRecord,
  RevenueSummary,
  TicketOrderRecord,
  TicketRecord,
} from "@shared/types";
import { api } from "../services/api";
import {
  executeOnchainTicketCheckin,
  formatWalletError,
  mintEventTicketOnChain,
  waitForTxCommitted,
} from "../services/ckbWallet";

export type OrganiserTab = "overview" | "events" | "orders" | "tickets" | "checkin" | "revenue";

interface OrganiserSectionProps {
  tab: OrganiserTab;
  events: EventRecord[];
  orders: TicketOrderRecord[];
  tickets: TicketRecord[];
  checkins: CheckinRecord[];
  revenue: RevenueSummary | null;
  signer: ccc.Signer | undefined;
  client: ccc.Client;
  walletAddress: string;
  onRefreshAll: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

function defaultFutureIso(daysAhead: number, hourOffset = 0): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000 + hourOffset * 3_600_000);
  d.setMinutes(0, 0, 0);
  return d.toISOString().slice(0, 16);
}

export function OrganiserSection(props: OrganiserSectionProps) {
  const { tab, events, orders, tickets, checkins, revenue, signer, client } = props;

  // Event form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("CKB Builder Meetup");
  const [description, setDescription] = useState(
    "Hands-on Nervos CKB & Fiber Network builder session."
  );
  const [location, setLocation] = useState("Hanoi");
  const [startTime, setStartTime] = useState(() => defaultFutureIso(14, 2));
  const [endTime, setEndTime] = useState(() => defaultFutureIso(14, 5));
  const [priceCkb, setPriceCkb] = useState("10");
  const [totalTickets, setTotalTickets] = useState("20");
  const [busy, setBusy] = useState(false);

  // Ticket issuance verification panel
  const [txProgress, setTxProgress] = useState("");
  const [lastVerification, setLastVerification] = useState<{
    orderId: string;
    verification: OnchainTicketVerification;
  } | null>(null);

  // Check-in scanner state
  const [selectedEventId, setSelectedEventId] = useState("");
  const [qrText, setQrText] = useState("");
  const [requireWalletSig, setRequireWalletSig] = useState(false);
  const [lastCheckinResult, setLastCheckinResult] = useState<{
    ok: boolean;
    message: string;
    ticket?: TicketRecord;
    checkin?: CheckinRecord;
  } | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!selectedEventId && events.length > 0) {
      const pub = events.find((e) => e.status === "Published") ?? events[0];
      setSelectedEventId(pub.id);
    }
  }, [events, selectedEventId]);

  useEffect(() => {
    if (!cameraActive) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer: number | undefined;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (cancelled || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();

        timer = window.setInterval(() => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) return;
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(img.data, img.width, img.height);
          if (decoded?.data) {
            setQrText(decoded.data);
            setCameraActive(false);
            props.onNotice("QR code scanned from camera. Click Verify & Check In.");
          }
        }, 350);
      } catch (err) {
        props.onError(
          `Camera unavailable (${err instanceof Error ? err.message : String(err)}). Use manual QR payload paste below.`
        );
        setCameraActive(false);
      }
    })();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [cameraActive]);

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    props.onError("");
    props.onNotice("");
    setBusy(true);
    try {
      const payload = {
        name,
        description,
        location,
        startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
        priceCkb,
        totalTickets: Number(totalTickets),
      };
      if (editingId) {
        const res = await api.updateDraftEvent("organiser", editingId, payload);
        props.onNotice(`Updated draft event ${res.event.id} (${res.event.name}).`);
        setEditingId(null);
      } else {
        const res = await api.createEvent("organiser", payload);
        props.onNotice(`Created draft event ${res.event.id} (${res.event.name}). Click Publish to open ticket sales.`);
      }
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish(eventId: string) {
    if (busy) return;
    props.onError("");
    setBusy(true);
    try {
      const res = await api.publishEvent("organiser", eventId);
      props.onNotice(`Published event ${res.event.id} (${res.event.name}). Attendees can now purchase tickets.`);
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function startEditDraft(ev: EventRecord) {
    setEditingId(ev.id);
    setName(ev.name);
    setDescription(ev.description);
    setLocation(ev.location);
    setStartTime(ev.startTime.slice(0, 16));
    setEndTime(ev.endTime.slice(0, 16));
    setPriceCkb(ev.priceCkb);
    setTotalTickets(String(ev.totalTickets));
  }

  async function handleIssueTicket(order: TicketOrderRecord) {
    if (busy) return;
    if (!signer) {
      props.onError("Connect your CKB Testnet organiser wallet (UTXO Global) to sign and fund ticket issuance.");
      return;
    }
    props.onError("");
    props.onNotice("");
    setBusy(true);
    try {
      setTxProgress("Preparing persistent issuance job...");
      const prep = await api.prepareIssuance("organiser", order.id);
      if (!prep.canSubmitNewTx) {
        setTxProgress("Existing issuance transaction found — verifying on CKB Testnet...");
        const ver = await api.verifyIssuance("organiser", order.id);
        setLastVerification({ orderId: order.id, verification: ver.verification });
        props.onNotice(`Reconciled issuance for ${order.id}: status = ${ver.job.status}`);
        await props.onRefreshAll();
        return;
      }

      const minted = await mintEventTicketOnChain({
        signer,
        client,
        attendeeAddress: order.attendeeWallet,
        eventId: order.eventId,
        numericEventId: prep.numericEventId,
        eventName: prep.eventName,
        orderId: order.id,
        onStatus: setTxProgress,
      });

      // Persist txHash immediately BEFORE awaiting block commitment (restart-safe)
      setTxProgress(`Recording submitted tx ${minted.txHash.slice(0, 12)}... in SQLite...`);
      await api.submitIssuance("organiser", order.id, {
        issuerWallet: minted.issuerWallet,
        txHash: minted.txHash,
        sporeId: minted.sporeId,
        stateTypeId: minted.stateTypeId,
      });

      const committed = await waitForTxCommitted(client, minted.txHash, setTxProgress);
      if (!committed) {
        props.onError(
          `Transaction ${minted.txHash} was broadcast and saved, but did not commit within timeout. Use Verify On-chain to reconcile.`
        );
        await props.onRefreshAll();
        return;
      }

      setTxProgress("Verifying committed transaction and live Spore Cell ownership on CKB Testnet...");
      const ver = await api.verifyIssuance("organiser", order.id);
      setLastVerification({ orderId: order.id, verification: ver.verification });
      props.onNotice(
        `Digital ticket ${ver.ticket.id} issued and verified on CKB Testnet! Spore ID: ${ver.ticket.sporeId}`
      );
      await props.onRefreshAll();
    } catch (err) {
      props.onError(formatWalletError(err));
    } finally {
      setBusy(false);
      setTxProgress("");
    }
  }

  async function handleVerifyIssuance(orderId: string) {
    if (busy) return;
    props.onError("");
    setBusy(true);
    setTxProgress("Querying CKB Testnet RPC for tx commitment & live Spore Cell...");
    try {
      const ver = await api.verifyIssuance("organiser", orderId);
      setLastVerification({ orderId, verification: ver.verification });
      props.onNotice(
        `On-chain check for ${orderId}: committed=${ver.verification.txCommitted}, sporeLive=${ver.verification.sporeLive}, ownerMatch=${ver.verification.ownerMatchesExpected}`
      );
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setTxProgress("");
    }
  }

  async function handleVerifyCheckin(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !selectedEventId) return;
    props.onError("");
    props.onNotice("");
    setBusy(true);
    try {
      const res = await api.verifyCheckin("organiser", {
        eventId: selectedEventId,
        payload: qrText,
        requireWalletSignature: requireWalletSig,
      });
      setLastCheckinResult({
        ok: true,
        message: `Check-in confirmed (off-chain SQLite, auth=${res.checkin.authMethod}) for ticket ${res.ticket.id}.`,
        ticket: res.ticket,
        checkin: res.checkin,
      });
      props.onNotice(`Ticket ${res.ticket.id} checked in successfully.`);
      await props.onRefreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLastCheckinResult({ ok: false, message: msg });
      props.onError(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleOnchainCheckin(ticket: TicketRecord) {
    if (busy) return;
    if (!signer) {
      props.onError("Connect the organiser wallet that issued this ticket to sign the on-chain Valid -> Used tx.");
      return;
    }
    if (!ticket.sporeId || !ticket.stateTypeId) {
      props.onError("Ticket does not have both Spore ID and ticket-state Type ID.");
      return;
    }
    props.onError("");
    setBusy(true);
    try {
      const txHash = await executeOnchainTicketCheckin({
        signer,
        client,
        sporeId: ticket.sporeId,
        stateTypeId: ticket.stateTypeId,
        onStatus: setTxProgress,
      });
      await api.recordOnchainCheckin("organiser", ticket.id, txHash);
      props.onNotice(`On-chain check-in (Valid -> Used) committed: ${txHash}`);
      await props.onRefreshAll();
    } catch (err) {
      props.onError(formatWalletError(err));
    } finally {
      setBusy(false);
      setTxProgress("");
    }
  }

  if (tab === "events") {
    return (
      <div>
        <div className="card">
          <h2>{editingId ? `Edit Draft Event (${editingId})` : "Create Event"}</h2>
          <form onSubmit={(e) => void handleSaveEvent(e)}>
            <div className="grid-2">
              <div>
                <label htmlFor="evName">Event Name</label>
                <input id="evName" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <label htmlFor="evLoc">Location</label>
                <input id="evLoc" value={location} onChange={(e) => setLocation(e.target.value)} required />
              </div>
              <div>
                <label htmlFor="evStart">Start Time</label>
                <input
                  id="evStart"
                  type="datetime-local"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="evEnd">End Time</label>
                <input
                  id="evEnd"
                  type="datetime-local"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="evPrice">Ticket Price (CKB)</label>
                <input
                  id="evPrice"
                  value={priceCkb}
                  onChange={(e) => setPriceCkb(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="evQty">Total Ticket Quantity</label>
                <input
                  id="evQty"
                  type="number"
                  min={1}
                  value={totalTickets}
                  onChange={(e) => setTotalTickets(e.target.value)}
                  required
                />
              </div>
            </div>
            <div style={{ marginTop: 10 }}>
              <label htmlFor="evDesc">Description</label>
              <input
                id="evDesc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="submit" className="primary" disabled={busy}>
                {editingId ? "Save Draft Changes" : "Create Draft Event"}
              </button>
              {editingId && (
                <button type="button" onClick={() => setEditingId(null)}>
                  Cancel Edit
                </button>
              )}
            </div>
          </form>
        </div>

        <div className="card">
          <h2>Events &amp; Inventory ({events.length})</h2>
          {events.length === 0 ? (
            <div className="muted">No events yet. Create and publish your first event above.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Location &amp; Time</th>
                  <th>Price</th>
                  <th>Available / Total</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td>
                      <strong>{ev.name}</strong>
                      <div className="mono muted">{ev.id}</div>
                    </td>
                    <td>
                      {ev.location}
                      <div className="muted">{new Date(ev.startTime).toLocaleString()}</div>
                    </td>
                    <td>{ev.priceCkb} CKB</td>
                    <td>
                      <strong>
                        {ev.availableTickets} / {ev.totalTickets}
                      </strong>
                    </td>
                    <td className={ev.status === "Published" ? "status-ok" : ""}>{ev.status}</td>
                    <td>
                      <div className="row" style={{ margin: 0 }}>
                        {ev.status === "Draft" && (
                          <>
                            <button onClick={() => startEditDraft(ev)} disabled={busy}>
                              Edit
                            </button>
                            <button
                              className="primary"
                              onClick={() => void handlePublish(ev.id)}
                              disabled={busy}
                            >
                              Publish
                            </button>
                          </>
                        )}
                      </div>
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

  if (tab === "orders") {
    return (
      <div className="card">
        <h2>Ticket Orders ({orders.length})</h2>
        <div className="banner-note">
          Order payment state (Fiber) is separate from on-chain ticket issuance (CKB Testnet). A
          Paid order still requires on-chain issuance in the Tickets tab.
        </div>
        {orders.length === 0 ? (
          <div className="muted">No ticket orders yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Event</th>
                <th>Attendee Wallet</th>
                <th>Amount</th>
                <th>Order Status</th>
                <th>Payment Hash</th>
                <th>Issuance</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((ord) => (
                <tr key={ord.id}>
                  <td className="mono">{ord.id}</td>
                  <td>{ord.eventName ?? ord.eventId}</td>
                  <td className="mono">
                    {ord.attendeeWallet.slice(0, 12)}...{ord.attendeeWallet.slice(-8)}
                  </td>
                  <td>{ord.amountCkb} CKB</td>
                  <td className={ord.status === "Paid" ? "status-ok" : ""}>
                    {ord.status}
                    {ord.lateSettlement ? " (Late)" : ""}
                  </td>
                  <td className="mono">
                    {ord.payment ? `${ord.payment.paymentHash.slice(0, 14)}...` : "—"}
                  </td>
                  <td>{ord.ticket?.issuanceStatus ?? ord.issuanceJob?.status ?? "Not started"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    );
  }

  if (tab === "tickets") {
    const paidOrders = orders.filter((o) => o.status === "Paid");
    return (
      <div>
        <div className="card">
          <h2>Digital Ticket Issuance (CKB Spore + ticket-state)</h2>
          <div className="banner-note">
            <strong>Capacity &amp; fee note:</strong> The attendee pays the ticket price (e.g. 10
            CKB) off-chain via Fiber Network. When the organiser signs on-chain issuance with UTXO
            Global Wallet, the organiser wallet funds the CKB Layer 1 Cell capacity (~213 CKB for
            the attendee&apos;s Spore NFT + ~219 CKB for the bound <code>ticket-state</code> Cell +
            L1 fee).
          </div>

          {txProgress && <div className="banner-note">{txProgress}</div>}

          {paidOrders.length === 0 ? (
            <div className="muted">No verified Paid orders awaiting ticket issuance yet.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Attendee Wallet</th>
                  <th>Job Status</th>
                  <th>Spore ID / Mint Tx</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {paidOrders.map((ord) => (
                  <tr key={ord.id}>
                    <td>
                      <div className="mono">{ord.id}</div>
                      <div className="muted">{ord.eventName}</div>
                    </td>
                    <td className="mono">
                      {ord.attendeeWallet.slice(0, 12)}...{ord.attendeeWallet.slice(-8)}
                    </td>
                    <td className={ord.issuanceJob?.status === "Verified" ? "status-ok" : ""}>
                      {ord.issuanceJob?.status ?? "AwaitingSignature"}
                    </td>
                    <td className="mono">
                      {ord.ticket?.sporeId ? (
                        <div>Spore: {ord.ticket.sporeId.slice(0, 16)}...</div>
                      ) : (
                        "—"
                      )}
                      {ord.ticket?.mintTxHash && (
                        <div>
                          Tx:{" "}
                          <a
                            href={`${CKB_TESTNET_EXPLORER}/transaction/${ord.ticket.mintTxHash}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {ord.ticket.mintTxHash.slice(0, 14)}...
                          </a>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="row" style={{ margin: 0 }}>
                        {(!ord.issuanceJob?.txHash || ord.issuanceJob.status === "Failed") && (
                          <button
                            className="primary"
                            onClick={() => void handleIssueTicket(ord)}
                            disabled={busy || !signer}
                          >
                            Issue On-chain Ticket (Sign)
                          </button>
                        )}
                        {ord.issuanceJob?.txHash && (
                          <button
                            onClick={() => void handleVerifyIssuance(ord.id)}
                            disabled={busy}
                          >
                            Verify On-chain
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {lastVerification && (
          <div className="card">
            <h2>Live On-chain Ownership Verification ({lastVerification.orderId})</h2>
            <div className="grid-2">
              <div>
                <strong>Tx Committed:</strong>{" "}
                <span className={lastVerification.verification.txCommitted ? "status-ok" : "status-err"}>
                  {String(lastVerification.verification.txCommitted)} ({lastVerification.verification.txStatus})
                </span>
              </div>
              <div>
                <strong>Spore Cell Live:</strong>{" "}
                <span className={lastVerification.verification.sporeLive ? "status-ok" : "status-err"}>
                  {String(lastVerification.verification.sporeLive)}
                </span>
              </div>
              <div>
                <strong>Owner Matches Attendee:</strong>{" "}
                <span
                  className={
                    lastVerification.verification.ownerMatchesExpected ? "status-ok" : "status-err"
                  }
                >
                  {String(lastVerification.verification.ownerMatchesExpected)}
                </span>
              </div>
              <div>
                <strong>On-chain ticket-state:</strong> {lastVerification.verification.stateStatus}
              </div>
            </div>
            <div className="mono" style={{ marginTop: 8 }}>
              <div>Live Owner: {lastVerification.verification.ownerAddress ?? "—"}</div>
              <div>Content: {lastVerification.verification.sporeContentText ?? "—"}</div>
            </div>
          </div>
        )}

        <div className="card">
          <h2>Issued Tickets ({tickets.length})</h2>
          {tickets.length === 0 ? (
            <div className="muted">No digital tickets issued yet.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Ticket ID</th>
                  <th>Event</th>
                  <th>Owner</th>
                  <th>On-chain Verified</th>
                  <th>Check-in</th>
                  <th>Optional On-chain Check-in</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id}>
                    <td className="mono">{t.id}</td>
                    <td>{t.eventName ?? t.eventId}</td>
                    <td className="mono">
                      {t.ownerWallet.slice(0, 12)}...{t.ownerWallet.slice(-8)}
                    </td>
                    <td className={t.onchainVerified ? "status-ok" : ""}>
                      {t.onchainVerified ? "Verified (Testnet)" : t.issuanceStatus}
                    </td>
                    <td className={t.checkedIn ? "status-ok" : ""}>
                      {t.checkedIn
                        ? t.onchainCheckinTxHash
                          ? "Used (On-chain)"
                          : "Checked In (Off-chain)"
                        : "Valid"}
                    </td>
                    <td>
                      {t.onchainCheckinTxHash ? (
                        <a
                          className="mono"
                          href={`${CKB_TESTNET_EXPLORER}/transaction/${t.onchainCheckinTxHash}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t.onchainCheckinTxHash.slice(0, 12)}...
                        </a>
                      ) : (
                        <button
                          onClick={() => void handleOnchainCheckin(t)}
                          disabled={busy || !signer || !t.onchainVerified}
                        >
                          Record Valid→Used On-chain
                        </button>
                      )}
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

  if (tab === "checkin") {
    return (
      <div>
        <div className="card">
          <h2>QR Check-in Scanner</h2>
          <div className="banner-note">
            Check-in verifies a short-lived single-use challenge bound to the event, ticket, Spore
            ID, and holder authorization. Static ticket IDs are rejected. Off-chain check-ins are
            enforced atomically in SQLite; optional on-chain <code>Valid → Used</code> recording is
            available in the Tickets tab.
          </div>

          <form onSubmit={(e) => void handleVerifyCheckin(e)}>
            <div className="grid-2">
              <div>
                <label htmlFor="chkEvent">Active Event for Check-in</label>
                <select
                  id="chkEvent"
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name} ({ev.id})
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setCameraActive((v) => !v)}
                  disabled={busy}
                >
                  {cameraActive ? "Stop Camera" : "Start Camera Scan"}
                </button>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, margin: 0 }}>
                  <input
                    type="checkbox"
                    style={{ width: "auto" }}
                    checked={requireWalletSig}
                    onChange={(e) => setRequireWalletSig(e.target.checked)}
                  />
                  Require wallet signature
                </label>
              </div>
            </div>

            {cameraActive && (
              <div style={{ marginTop: 10 }}>
                <video
                  ref={videoRef}
                  style={{ width: "100%", maxWidth: 360, border: "1px solid #d4d4d4" }}
                />
                <canvas ref={canvasRef} style={{ display: "none" }} />
              </div>
            )}

            <div style={{ marginTop: 10 }}>
              <label htmlFor="qrPayload">Scanned or Pasted Check-in QR Payload (JSON)</label>
              <textarea
                id="qrPayload"
                rows={4}
                placeholder='{"v":1,"challengeId":"CHG-...","ticketId":"TKT-...", ...}'
                value={qrText}
                onChange={(e) => setQrText(e.target.value)}
                required
              />
            </div>

            <div className="row" style={{ marginTop: 10 }}>
              <button type="submit" className="primary" disabled={busy || !selectedEventId}>
                Verify &amp; Confirm Check-in
              </button>
              <button type="button" onClick={() => setQrText("")}>
                Clear
              </button>
            </div>
          </form>

          {lastCheckinResult && (
            <div className={lastCheckinResult.ok ? "banner-ok" : "banner-err"} style={{ marginTop: 12 }}>
              <strong>{lastCheckinResult.ok ? "CHECK-IN ACCEPTED: " : "CHECK-IN REJECTED: "}</strong>
              {lastCheckinResult.message}
            </div>
          )}
        </div>

        <div className="card">
          <h2>Check-in Log ({checkins.length})</h2>
          {checkins.length === 0 ? (
            <div className="muted">No check-ins recorded yet.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Check-in ID</th>
                  <th>Ticket ID</th>
                  <th>Event ID</th>
                  <th>Auth Method</th>
                  <th>Mode</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {checkins.map((c) => (
                  <tr key={c.id}>
                    <td className="mono">{c.id}</td>
                    <td className="mono">{c.ticketId}</td>
                    <td className="mono">{c.eventId}</td>
                    <td>{c.authMethod}</td>
                    <td>{c.mode}</td>
                    <td>{new Date(c.checkedInAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  // Revenue tab
  return (
    <div className="card">
      <h2>Confirmed Revenue</h2>
      {revenue && <div className="banner-note">{revenue.sharedReceiverNote}</div>}
      <div className="grid-2">
        <div className="stat-box">
          <div className="stat-label">Ticket Sales Revenue (Confirmed Paid Only)</div>
          <div className="stat-value">{revenue ? `${revenue.ticketRevenueCkb} CKB` : "0 CKB"}</div>
          <div className="muted">
            {revenue ? `${revenue.ticketPaidCount} paid ticket order(s)` : ""}
          </div>
        </div>
        <div className="stat-box">
          <div className="stat-label">On-site Merchant Revenue (Confirmed Paid Only)</div>
          <div className="stat-value">
            {revenue ? `${revenue.merchantRevenueCkb} CKB` : "0 CKB"}
          </div>
          <div className="muted">
            {revenue ? `${revenue.merchantPaidCount} paid merchant order(s)` : ""}
          </div>
        </div>
      </div>
    </div>
  );
}
