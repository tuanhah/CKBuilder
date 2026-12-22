import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";

interface NodeHealth {
  name: string;
  online: boolean;
  version?: string;
  nodeId?: string;
  error?: string;
}

interface HealthResponse {
  ok: boolean;
  merchant: NodeHealth;
  payer: NodeHealth;
}

interface OrderRecord {
  orderId: string;
  productName: string;
  amountCkb: string;
  invoice: string;
  paymentHash: string;
  paymentStatus: "pending" | "paid" | "expired" | "failed";
  fulfilled: boolean;
  createdAt: number;
  expiresAt: number;
  paidAt: number | null;
  fulfilledAt: number | null;
}

function formatCountdown(expiresAt: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((expiresAt - nowMs) / 1000));
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [productName, setProductName] = useState("Event Pass Ticket");
  const [amountCkb, setAmountCkb] = useState("10");

  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);
  const [qrUrl, setQrUrl] = useState("");
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadHealthAndOrders = useCallback(async () => {
    try {
      const [hRes, oRes] = await Promise.all([fetch("/api/health"), fetch("/api/orders")]);
      if (hRes.ok) setHealth((await hRes.json()) as HealthResponse);
      if (oRes.ok) {
        const data = (await oRes.json()) as { orders: OrderRecord[] };
        setOrders(data.orders);
      }
    } catch (err) {
      setError(`Backend unreachable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  useEffect(() => {
    void loadHealthAndOrders();
  }, [loadHealthAndOrders]);

  // Countdown tick
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Generate QR code whenever active order invoice changes
  useEffect(() => {
    if (!activeOrder?.invoice) {
      setQrUrl("");
      return;
    }
    void QRCode.toDataURL(activeOrder.invoice, { width: 160, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(""));
  }, [activeOrder?.invoice]);

  // Auto-poll verified payment status on backend while pending
  useEffect(() => {
    if (!activeOrder || activeOrder.paymentStatus !== "pending") return;
    const t = setInterval(async () => {
      try {
        const res = await fetch(`/api/orders/${activeOrder.orderId}`);
        if (!res.ok) return;
        const data = (await res.json()) as { order: OrderRecord };
        setActiveOrder(data.order);
        if (data.order.paymentStatus !== "pending") {
          void loadHealthAndOrders();
        }
      } catch {
        // Ignore transient poll error
      }
    }, 2500);
    return () => clearInterval(t);
  }, [activeOrder, loadHealthAndOrders]);

  async function onCreateOrder() {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productName, amountCkb }),
      });
      const data = (await res.json()) as { order?: OrderRecord; error?: string };
      if (!res.ok || !data.order) {
        throw new Error(data.error || "Failed to create order");
      }
      setActiveOrder(data.order);
      setMessage(`Order ${data.order.orderId} created. Waiting for Fiber payment.`);
      await loadHealthAndOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onVerifyStatus() {
    if (!activeOrder) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${activeOrder.orderId}`);
      const data = (await res.json()) as { order?: OrderRecord; error?: string };
      if (!res.ok || !data.order) throw new Error(data.error || "Verification failed");
      setActiveOrder(data.order);
      await loadHealthAndOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onPayViaNode() {
    if (!activeOrder) return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${activeOrder.orderId}/pay`, { method: "POST" });
      const data = (await res.json()) as {
        order?: OrderRecord;
        payment?: { status: string; feeCkb: string; idempotentReplay: boolean };
        error?: string;
      };
      if (!res.ok || !data.order) throw new Error(data.error || "Payment failed");
      setActiveOrder(data.order);
      setMessage(
        `Payer status: ${data.payment?.status} | fee=${data.payment?.feeCkb} CKB | replay=${data.payment?.idempotentReplay}`
      );
      await loadHealthAndOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onFulfill() {
    if (!activeOrder) return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${activeOrder.orderId}/fulfill`, { method: "POST" });
      const data = (await res.json()) as { order?: OrderRecord; error?: string };
      if (!res.ok || !data.order) throw new Error(data.error || "Fulfilment failed");
      setActiveOrder(data.order);
      setMessage(`Order ${data.order.orderId} fulfilled after verified Fiber settlement.`);
      await loadHealthAndOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>Fiber Checkout Playground</h1>

      {error && (
        <div className="box" role="alert">
          <strong>Error:</strong> {error}
        </div>
      )}
      {message && <div className="box">{message}</div>}

      <section>
        <h2>Fiber Nodes</h2>
        <div className="row">
          <span>
            Merchant ({health?.merchant.name ?? "charlie"}):{" "}
            <strong>{health?.merchant.online ? `Online (${health.merchant.version})` : "Offline"}</strong>
          </span>
          <span>
            Payer ({health?.payer.name ?? "alice"}):{" "}
            <strong>{health?.payer.online ? `Online (${health.payer.version})` : "Offline"}</strong>
          </span>
          <button onClick={() => void loadHealthAndOrders()} disabled={busy}>
            Refresh
          </button>
        </div>
        <div style={{ fontSize: 12 }}>
          Note: Standard CKB wallets (such as UTXO Global) do not directly pay Fiber invoices. Use a
          Fiber-compatible client or the test payer node below.
        </div>
      </section>

      <section>
        <h2>Create Order</h2>
        <div className="row">
          <div style={{ flex: 1 }}>
            <label htmlFor="prod">Product / Ticket Name</label>
            <input
              id="prod"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
            />
          </div>
          <div style={{ width: 140 }}>
            <label htmlFor="price">Price (CKB)</label>
            <input
              id="price"
              value={amountCkb}
              onChange={(e) => setAmountCkb(e.target.value)}
            />
          </div>
        </div>
        <button onClick={() => void onCreateOrder()} disabled={busy || !health?.merchant.online}>
          Create Order
        </button>
      </section>

      {activeOrder && (
        <section>
          <h2>Active Checkout: {activeOrder.orderId}</h2>
          <div>
            <strong>Product:</strong> {activeOrder.productName} ({activeOrder.amountCkb} CKB)
          </div>
          <div>
            <strong>Payment Status:</strong> {activeOrder.paymentStatus} |{" "}
            <strong>Fulfilled:</strong> {activeOrder.fulfilled ? "Yes" : "No"}
          </div>
          <div>
            <strong>Expires in:</strong>{" "}
            {activeOrder.paymentStatus === "paid"
              ? "Settled"
              : formatCountdown(activeOrder.expiresAt, nowMs)}
          </div>
          <div>
            <strong>Payment Hash:</strong> <span className="mono">{activeOrder.paymentHash}</span>
          </div>
          <div>
            <strong>Fiber Invoice:</strong> <span className="mono">{activeOrder.invoice}</span>
          </div>
          {qrUrl && (
            <div className="qr">
              <img src={qrUrl} alt="Fiber Invoice QR" width={160} height={160} />
            </div>
          )}

          <div className="row" style={{ marginTop: 12 }}>
            <button
              onClick={() => void onPayViaNode()}
              disabled={busy || !health?.payer.online}
            >
              Pay via {health?.payer.name ?? "alice"} Node
            </button>
            <button onClick={() => void onVerifyStatus()} disabled={busy}>
              Verify Settlement
            </button>
            <button
              onClick={() => void onFulfill()}
              disabled={busy || activeOrder.paymentStatus !== "paid"}
            >
              Fulfill Order
            </button>
          </div>
        </section>
      )}

      <section>
        <h2>Orders ({orders.length})</h2>
        {orders.length === 0 ? (
          <div>No orders yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Product</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Fulfilled</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.orderId}>
                  <td className="mono">{o.orderId}</td>
                  <td>{o.productName}</td>
                  <td>{o.amountCkb} CKB</td>
                  <td>{o.paymentStatus}</td>
                  <td>{o.fulfilled ? "Yes" : "No"}</td>
                  <td>
                    <button onClick={() => setActiveOrder(o)}>Select</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
