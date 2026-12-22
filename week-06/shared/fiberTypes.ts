/**
 * TypeScript interfaces matching official Fiber Network Node (`fnn` v0.10.1) JSON-RPC schemas.
 */

export type FiberNodeName = "alice" | "bob" | "charlie";

export interface NodeInfoResult {
  version: string;
  commit_hash?: string;
  pubkey: string;
  node_name?: string;
  addresses: string[];
  chain_hash: string;
  open_channel_auto_accept_min_ckb_funding_amount?: string;
  auto_accept_channel_ckb_funding_amount?: string;
  default_funding_lock_script?: {
    code_hash: string;
    hash_type: string;
    args: string;
  };
  tlc_expiry_delta?: string;
  tlc_min_value?: string;
  tlc_fee_proportional_millionths?: string;
  channel_count?: string;
  pending_channel_count?: string;
  peers_count?: string;
}

export interface PeerInfo {
  pubkey: string;
  address: string;
}

export interface ChannelStateObj {
  state_name: string;
  state_flags?: string[];
}

export interface ChannelInfo {
  channel_id: string;
  is_public: boolean;
  is_acceptor?: boolean;
  is_one_way?: boolean;
  channel_outpoint?: string | null;
  pubkey: string;
  funding_udt_type_script?: unknown | null;
  state: ChannelStateObj;
  local_balance: string;
  offered_tlc_balance: string;
  remote_balance: string;
  received_tlc_balance: string;
  latest_commitment_transaction_hash?: string | null;
  created_at?: string;
  enabled?: boolean;
  tlc_expiry_delta?: string;
  tlc_fee_proportional_millionths?: string;
  failure_detail?: string | null;
}

export interface InvoiceInnerData {
  payment_hash: string;
  timestamp: string;
  attrs: Array<Record<string, unknown>>;
}

export interface InvoiceData {
  currency: "Fibb" | "Fibt" | "Fibd";
  amount?: string;
  data?: InvoiceInnerData;
  // Optional flat fields supported by mock fixtures
  payment_hash?: string;
  timestamp?: string;
  attrs?: Array<Record<string, unknown>>;
}

export function extractPaymentHash(inv: InvoiceData): string {
  const h = inv.data?.payment_hash ?? inv.payment_hash;
  if (!h) throw new Error("Missing payment_hash in Fiber invoice response");
  return h;
}

export function extractInvoiceTimestamp(inv: InvoiceData): string {
  return inv.data?.timestamp ?? inv.timestamp ?? "0x0";
}

export function extractInvoiceAttrs(inv: InvoiceData): Array<Record<string, unknown>> {
  return inv.data?.attrs ?? inv.attrs ?? [];
}

export interface NewInvoiceResult {
  invoice_address: string;
  invoice: InvoiceData;
}

export type InvoiceStatus = "Open" | "Received" | "Paid" | "Cancelled" | "Expired";

export interface GetInvoiceResult {
  invoice_address: string;
  invoice: InvoiceData;
  status: InvoiceStatus;
}

export interface ParseInvoiceResult {
  invoice: InvoiceData;
}

export type PaymentStatus = "Created" | "Inflight" | "Success" | "Failed";

export interface PaymentResult {
  payment_hash: string;
  status: PaymentStatus;
  created_at: string;
  last_updated_at: string;
  failed_error?: string | null;
  fee: string;
  custom_records?: Record<string, string> | null;
  router?: {
    nodes: Array<{
      pubkey: string;
      channel_outpoint: string;
      amount: string;
      expiry: string;
    }>;
  };
}

export interface GraphChannelInfo {
  channel_outpoint: string;
  node1: string;
  node2: string;
  capacity: string;
  update_info_of_node1?: {
    fee_rate?: string;
    outbound_liquidity?: string;
    enabled?: boolean;
  } | null;
  update_info_of_node2?: {
    fee_rate?: string;
    outbound_liquidity?: string;
    enabled?: boolean;
  } | null;
}

export interface FiberRpcTransport {
  call<T = unknown>(method: string, params?: unknown[], timeoutMs?: number): Promise<T>;
}
