import "dotenv/config";
import type {
  ChannelInfo,
  FiberNodeName,
  FiberRpcTransport,
  GetInvoiceResult,
  GraphChannelInfo,
  NewInvoiceResult,
  NodeInfoResult,
  ParseInvoiceResult,
  PaymentResult,
  PeerInfo,
} from "./fiberTypes.js";

export class FiberRpcError extends Error {
  readonly code: number | string;
  readonly method: string;
  readonly isNetworkError: boolean;
  readonly isTimeout: boolean;

  constructor(params: {
    message: string;
    code: number | string;
    method: string;
    isNetworkError?: boolean;
    isTimeout?: boolean;
  }) {
    super(params.message);
    this.name = "FiberRpcError";
    this.code = params.code;
    this.method = params.method;
    this.isNetworkError = Boolean(params.isNetworkError);
    this.isTimeout = Boolean(params.isTimeout);
  }
}

export const DEFAULT_NODE_URLS: Record<FiberNodeName, string> = {
  alice: process.env.FIBER_ALICE_RPC || "http://127.0.0.1:8227",
  bob: process.env.FIBER_BOB_RPC || "http://127.0.0.1:8237",
  charlie: process.env.FIBER_CHARLIE_RPC || "http://127.0.0.1:8247",
};

export function getNodeRpcUrl(node: FiberNodeName): string {
  if (node === "alice") return process.env.FIBER_ALICE_RPC || "http://127.0.0.1:8227";
  if (node === "bob") return process.env.FIBER_BOB_RPC || "http://127.0.0.1:8237";
  return process.env.FIBER_CHARLIE_RPC || "http://127.0.0.1:8247";
}

export class HttpFiberTransport implements FiberRpcTransport {
  readonly url: string;
  readonly defaultTimeoutMs: number;
  private reqId = 1;

  constructor(url: string, defaultTimeoutMs = 15_000) {
    this.url = url;
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  async call<T = unknown>(
    method: string,
    params: unknown[] = [],
    timeoutMs = this.defaultTimeoutMs
  ): Promise<T> {
    const id = this.reqId++;
    let response: Response;
    try {
      response = await fetch(this.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTimeout =
        (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) ||
        msg.toLowerCase().includes("timeout");
      throw new FiberRpcError({
        message: isTimeout
          ? `Fiber RPC timeout after ${timeoutMs}ms calling ${method} on ${this.url}`
          : `Fiber RPC connection failed (${this.url}): ${msg}`,
        code: isTimeout ? "TIMEOUT" : "NETWORK_ERROR",
        method,
        isNetworkError: !isTimeout,
        isTimeout,
      });
    }

    if (!response.ok) {
      throw new FiberRpcError({
        message: `HTTP ${response.status} from ${this.url} on ${method}`,
        code: response.status,
        method,
        isNetworkError: true,
      });
    }

    const payload = (await response.json()) as {
      result?: T;
      error?: { code: number; message: string };
    };

    if (payload.error) {
      throw new FiberRpcError({
        message: payload.error.message,
        code: payload.error.code,
        method,
      });
    }

    return payload.result as T;
  }
}

export class FiberRpcClient {
  readonly transport: FiberRpcTransport;

  constructor(transportOrUrl: FiberRpcTransport | string, timeoutMs = 15_000) {
    this.transport =
      typeof transportOrUrl === "string"
        ? new HttpFiberTransport(transportOrUrl, timeoutMs)
        : transportOrUrl;
  }

  static forNode(node: FiberNodeName, timeoutMs = 15_000): FiberRpcClient {
    return new FiberRpcClient(getNodeRpcUrl(node), timeoutMs);
  }

  nodeInfo(): Promise<NodeInfoResult> {
    return this.transport.call<NodeInfoResult>("node_info", []);
  }

  connectPeer(address: string, save = true): Promise<null> {
    return this.transport.call<null>("connect_peer", [{ address, save }]);
  }

  listPeers(): Promise<{ peers: PeerInfo[] }> {
    return this.transport.call<{ peers: PeerInfo[] }>("list_peers", []);
  }

  openChannel(params: {
    pubkey: string;
    funding_amount: string;
    public?: boolean;
    tlc_fee_proportional_millionths?: string;
  }): Promise<{ temporary_channel_id: string }> {
    return this.transport.call<{ temporary_channel_id: string }>("open_channel", [params]);
  }

  acceptChannel(params: {
    temporary_channel_id: string;
    funding_amount: string;
  }): Promise<{ channel_id: string }> {
    return this.transport.call<{ channel_id: string }>("accept_channel", [params]);
  }

  abandonChannel(channelId: string): Promise<null> {
    return this.transport.call<null>("abandon_channel", [{ channel_id: channelId }]);
  }

  listChannels(includeClosed = false, pubkey?: string): Promise<{ channels: ChannelInfo[] }> {
    const arg: Record<string, unknown> = { include_closed: includeClosed };
    if (pubkey) arg.pubkey = pubkey;
    return this.transport.call<{ channels: ChannelInfo[] }>("list_channels", [arg]);
  }

  newInvoice(params: {
    amount: string;
    currency: "Fibb" | "Fibt" | "Fibd";
    payment_preimage: string;
    description?: string;
    expiry?: string;
  }): Promise<NewInvoiceResult> {
    return this.transport.call<NewInvoiceResult>("new_invoice", [params]);
  }

  parseInvoice(invoice: string): Promise<ParseInvoiceResult> {
    return this.transport.call<ParseInvoiceResult>("parse_invoice", [{ invoice }]);
  }

  getInvoice(paymentHash: string): Promise<GetInvoiceResult> {
    return this.transport.call<GetInvoiceResult>("get_invoice", [{ payment_hash: paymentHash }]);
  }

  cancelInvoice(paymentHash: string): Promise<GetInvoiceResult> {
    return this.transport.call<GetInvoiceResult>("cancel_invoice", [{ payment_hash: paymentHash }]);
  }

  sendPayment(params: {
    invoice: string;
    max_fee_amount?: string;
    timeout?: string;
    dry_run?: boolean;
  }): Promise<PaymentResult> {
    return this.transport.call<PaymentResult>("send_payment", [params]);
  }

  getPayment(paymentHash: string): Promise<PaymentResult> {
    return this.transport.call<PaymentResult>("get_payment", [{ payment_hash: paymentHash }]);
  }

  buildRouter(params: {
    amount?: string;
    hops_info: Array<{ pubkey: string; channel_outpoint?: string }>;
    final_tlc_expiry_delta?: string;
  }): Promise<{ router_hops: unknown[] }> {
    return this.transport.call<{ router_hops: unknown[] }>("build_router", [params]);
  }

  graphChannels(limit = "0x32"): Promise<{ channels: GraphChannelInfo[]; last_cursor: string }> {
    return this.transport.call<{ channels: GraphChannelInfo[]; last_cursor: string }>(
      "graph_channels",
      [{ limit }]
    );
  }
}
