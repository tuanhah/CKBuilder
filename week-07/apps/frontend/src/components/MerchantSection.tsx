import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { EventRecord, MerchantOrderRecord, RevenueSummary } from "@shared/types";
import { api } from "../services/api";

export type MerchantTab = "create" | "orders" | "revenue";

interface MerchantSectionProps {
  tab: MerchantTab;
  events: EventRecord[];
  merchantOrders: MerchantOrderRecord[];
  revenue: RevenueSummary | null;
  onRefreshAll: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const PRESET_PRODUCTS = [
  { name: "Water", priceCkb: "2" },
  { name: "Coffee", priceCkb: "5" },
  { name: "Event Merchandise", priceCkb: "10" },
];

export function MerchantSection(props: MerchantSectionProps) {
  const { tab, events, merchantOrders, revenue } = props;
  const [productName, setProductName] = useState("Coffee");
  const [amountCkb, setAmountCkb] = useState("5");
  const [eventId, setEventId] = useState("");
  const [activeOrder, setActiveOrder] = useState<MerchantOrderRecord | null>(null);
  const [qrUrl, setQrUrl] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!activeOrder?.payment?.invoice) {
      setQrUrl("");
      return;
    }
    void QRCode.toDataURL(activeOrder.payment.invoice, { width: 170, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(""));
  }, [activeOrder?.payment?.invoice]);

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    props.onError("");
    props.onNotice("");
    setBusy(true);
    try {
      const res = await api.createMerchantOrder("merchant", {
        productName,
        amountCkb,
        eventId: eventId || undefined,
      });
      setActiveOrder(res.order);
      props.onNotice(`Created merchant order ${res.order.id} (${res.order.productName}, ${res.order.amountCkb} CKB).`);
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handlePayDemo() {
    if (!activeOrder || busy) return;
    props.onError("");
    setBusy(true);
    try {
      const res = await api.payMerchantOrderWithTestnetNode("merchant", activeOrder.id);
      setActiveOrder(res.order);
      if (res.order.status === "Paid") {
        props.onNotice(`Merchant payment verified (fee ${res.paymentResult.feeCkb} CKB). Order ${res.order.id} is Paid.`);
      } else {
        props.onError(`Payment status: ${res.paymentResult.status} ${res.paymentResult.failedError ?? ""}`);
      }
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    if (!activeOrder || busy) return;
    props.onError("");
    setBusy(true);
    try {
      const res = await api.verifyMerchantOrder("merchant", activeOrder.id);
      setActiveOrder(res.order);
      props.onNotice(`Merchant order ${res.order.id} status: ${res.order.status}`);
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleFulfill() {
    if (!activeOrder || busy) return;
    props.onError("");
    setBusy(true);
    try {
      const res = await api.fulfillMerchantOrder("merchant", activeOrder.id);
      setActiveOrder(res.order);
      props.onNotice(`Merchant order ${res.order.id} fulfilled.`);
      await props.onRefreshAll();
    } catch (err) {
      props.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (tab === "create") {
    return (
      <div>
        <div className="card">
          <h2>Create On-site Merchant Payment</h2>
          <div className="banner-note">
            On-site merchant payments reuse the shared Fiber payment service, never issue event
            tickets, and are tracked separately from ticket sales revenue.
            {revenue ? ` ${revenue.sharedReceiverNote}` : ""}
          </div>

          <div className="row">
            {PRESET_PRODUCTS.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => {
                  setProductName(p.name);
                  setAmountCkb(p.priceCkb);
                }}
              >
                {p.name} ({p.priceCkb} CKB)
              </button>
            ))}
          </div>

          <form onSubmit={(e) => void handleCreateOrder(e)}>
            <div className="grid-3">
              <div>
                <label htmlFor="mProd">Product</label>
                <input
                  id="mProd"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="mPrice">Amount (CKB)</label>
                <input
                  id="mPrice"
                  value={amountCkb}
                  onChange={(e) => setAmountCkb(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="mEvent">Event (Optional)</label>
                <select id="mEvent" value={eventId} onChange={(e) => setEventId(e.target.value)}>
                  <option value="">None</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <button type="submit" className="primary" disabled={busy}>
                Generate Fiber Invoice
              </button>
            </div>
          </form>
        </div>

        {activeOrder && (
          <div className="card">
            <h2>Active Merchant Invoice — {activeOrder.id}</h2>
            <div className="grid-2" style={{ marginBottom: 8 }}>
              <div>
                <strong>Product:</strong> {activeOrder.productName} ({activeOrder.amountCkb} CKB)
              </div>
              <div>
                <strong>Status:</strong>{" "}
                <span className={activeOrder.status === "Paid" ? "status-ok" : ""}>
                  {activeOrder.status}
                </span>{" "}
                | <strong>Fulfilled:</strong> {activeOrder.fulfilled ? "Yes" : "No"}
              </div>
            </div>
            {activeOrder.payment && (
              <div>
                <div>
                  <strong>Payment Hash:</strong>{" "}
                  <span className="mono">{activeOrder.payment.paymentHash}</span>
                </div>
                <div className="mono" style={{ border: "1px solid #e0e0e0", padding: 8, marginTop: 6 }}>
                  {activeOrder.payment.invoice}
                </div>
                {qrUrl && (
                  <div className="qr-wrap">
                    <img src={qrUrl} alt="Merchant Invoice QR" width={170} height={170} />
                  </div>
                )}
              </div>
            )}
            <div className="row" style={{ marginTop: 8 }}>
              <button
                className="primary"
                onClick={() => void handlePayDemo()}
                disabled={busy || activeOrder.status !== "Pending"}
              >
                Pay with Testnet Fiber Node
              </button>
              <button onClick={() => void handleVerify()} disabled={busy}>
                Verify Settlement
              </button>
              <button
                onClick={() => void handleFulfill()}
                disabled={busy || activeOrder.status !== "Paid" || activeOrder.fulfilled}
              >
                Fulfill Order
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (tab === "orders") {
    return (
      <div className="card">
        <h2>Merchant Orders ({merchantOrders.length})</h2>
        {merchantOrders.length === 0 ? (
          <div className="muted">No merchant orders yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Product</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Fulfilled</th>
                <th>Payment Hash</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {merchantOrders.map((ord) => (
                <tr key={ord.id}>
                  <td className="mono">{ord.id}</td>
                  <td>{ord.productName}</td>
                  <td>{ord.amountCkb} CKB</td>
                  <td className={ord.status === "Paid" ? "status-ok" : ""}>{ord.status}</td>
                  <td>{ord.fulfilled ? "Yes" : "No"}</td>
                  <td className="mono">
                    {ord.payment ? `${ord.payment.paymentHash.slice(0, 14)}...` : "—"}
                  </td>
                  <td>
                    <button onClick={() => setActiveOrder(ord)}>Inspect</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Merchant Revenue</h2>
      {revenue && <div className="banner-note">{revenue.sharedReceiverNote}</div>}
      <div className="grid-2">
        <div className="stat-box">
          <div className="stat-label">On-site Merchant Revenue (Confirmed Paid)</div>
          <div className="stat-value">
            {revenue ? `${revenue.merchantRevenueCkb} CKB` : "0 CKB"}
          </div>
          <div className="muted">
            {revenue ? `${revenue.merchantPaidCount} confirmed merchant order(s)` : ""}
          </div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Ticket Sales Revenue (Separate Account)</div>
          <div className="stat-value">{revenue ? `${revenue.ticketRevenueCkb} CKB` : "0 CKB"}</div>
          <div className="muted">
            {revenue ? `${revenue.ticketPaidCount} confirmed ticket order(s)` : ""}
          </div>
        </div>
      </div>
    </div>
  );
}
