import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import { FiberPaymentService } from "../../02_payment_service/src/paymentService.js";
import { OrderPaymentService } from "../../04_order_payment/src/orderPaymentService.js";
import { OrderStore } from "../../04_order_payment/src/orderStore.js";
import { FiberRpcClient } from "../../shared/fiberRpcClient.js";
import type { FiberNodeName } from "../../shared/fiberTypes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const week06Root = path.resolve(__dirname, "..", "..");

const PORT = Number(process.env.CHECKOUT_PORT || 4006);
const MERCHANT_NODE = (process.env.MERCHANT_NODE || "charlie") as FiberNodeName;
const PAYER_NODE = (process.env.PAYER_NODE || "alice") as FiberNodeName;
const DB_PATH = path.resolve(week06Root, process.env.ORDERS_DB_PATH || ".data/orders.db");

const merchantClient = FiberRpcClient.forNode(MERCHANT_NODE);
const payerClient = FiberRpcClient.forNode(PAYER_NODE);

const merchantPayments = new FiberPaymentService(merchantClient);
const payerPayments = new FiberPaymentService(payerClient);

const store = new OrderStore(DB_PATH);
const orders = new OrderPaymentService(store, merchantPayments);

const app = express();
app.use(cors());
app.use(express.json());

async function checkNode(name: FiberNodeName, client: FiberRpcClient) {
  try {
    const info = await client.nodeInfo();
    return { name, online: true, version: info.version, nodeId: info.pubkey };
  } catch (err) {
    return {
      name,
      online: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

app.get("/api/health", async (_req, res) => {
  const [merchant, payer] = await Promise.all([
    checkNode(MERCHANT_NODE, merchantClient),
    checkNode(PAYER_NODE, payerClient),
  ]);
  res.json({ ok: merchant.online, merchant, payer, dbPath: DB_PATH });
});

app.get("/api/orders", (_req, res) => {
  res.json({ orders: orders.listOrders() });
});

app.post("/api/orders", async (req, res) => {
  try {
    const { productName, amountCkb, expirySeconds } = req.body as {
      productName?: string;
      amountCkb?: string | number;
      expirySeconds?: number;
    };
    const created = await orders.createOrder({
      productName: productName ?? "",
      amountCkb: amountCkb ?? "0",
      expirySeconds: expirySeconds ? Number(expirySeconds) : 600,
    });
    res.status(201).json({ order: created });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/api/orders/:orderId", async (req, res) => {
  try {
    const verified = await orders.verifyOrderPayment(req.params.orderId);
    res.json({ order: verified });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/orders/:orderId/pay", async (req, res) => {
  try {
    const existing = orders.getOrder(req.params.orderId);
    if (!existing) {
      res.status(404).json({ error: `Order not found: ${req.params.orderId}` });
      return;
    }

    // Pay from local payer test node with idempotency key = orderId
    const payment = await payerPayments.sendPayment({
      invoice: existing.invoice,
      idempotencyKey: existing.orderId,
    });

    // Authoritatively verify settlement on the merchant node
    const verified = await orders.verifyOrderPayment(existing.orderId, payment.paymentHash);
    res.json({ payment, order: verified });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/orders/:orderId/fulfill", async (req, res) => {
  try {
    const fulfilled = await orders.fulfillOrder(req.params.orderId);
    res.json({ order: fulfilled });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

const server = app.listen(PORT, "127.0.0.1", async () => {
  console.log(`Fiber Checkout Backend listening on http://127.0.0.1:${PORT}`);
  console.log(`  Merchant node : ${MERCHANT_NODE}`);
  console.log(`  Payer node    : ${PAYER_NODE}`);
  console.log(`  Orders SQLite : ${DB_PATH}`);

  try {
    const recovered = await orders.reconcilePendingOrders();
    if (recovered.length > 0) {
      console.log(`  Reconciled ${recovered.length} pending order(s) on startup.`);
    }
  } catch {
    console.log("  Startup reconciliation skipped (merchant Fiber node currently offline).");
  }
});

process.on("SIGINT", () => {
  server.close(() => {
    store.close();
    process.exit(0);
  });
});
