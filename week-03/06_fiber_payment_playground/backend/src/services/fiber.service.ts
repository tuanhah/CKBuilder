import { randomBytes } from 'node:crypto';
import "dotenv/config";

export type FiberNode = "alice" | "bob";

const nodes = {
  alice: process.env.FIBER_NODE_A_RPC || "http://127.0.0.1:8227",
  bob: process.env.FIBER_NODE_B_RPC || "http://127.0.0.1:8237",
};

export async function fiberRpc(
  node: FiberNode,
  method: string,
  params: unknown[] = []
) {
  const response = await fetch(nodes[node], {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`HTTP error: ${response.status}`);
  }

  const data = await response.json();

  if (data.error) {
    throw new Error(data.error.message);
  }

  return data.result;
}

export function getNodeInfo(node: FiberNode) {
  return fiberRpc(node, "node_info");
}

export function getChannels(node: FiberNode) {
  return fiberRpc(node, "list_channels", [
    { include_closed: false },
  ]);
}

export function getPeers(node: FiberNode) {
  return fiberRpc(node, "list_peers");
}

export function createInvoice(
  node: FiberNode,
  amount: number,
  description: string
) {
  return fiberRpc(node, "new_invoice", [
    {
      amount: "0x" + (BigInt(amount) * 100000000n).toString(16),
      currency: "Fibt",
      payment_preimage: "0x" + randomBytes(32).toString("hex"),
      description,
      expiry: "0xe10",
    },
  ]);
}

export function sendPayment(node: FiberNode, invoice: string) {
  return fiberRpc(node, "send_payment", [{ invoice }]);
}

export function getPayment(node: FiberNode, paymentHash: string) {
  return fiberRpc(node, "get_payment", [
    { payment_hash: paymentHash },
  ]);
}

export function getInvoice(node: FiberNode, paymentHash: string) {
  return fiberRpc(node, "get_invoice", [
    { payment_hash: paymentHash },
  ]);
}

