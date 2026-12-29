export type UserRole = "organiser" | "attendee" | "merchant";

export type EventStatus = "Draft" | "Published" | "Closed" | "Cancelled";
export type OrderStatus = "Pending" | "Paid" | "Expired" | "Cancelled";
export type PaymentRecordStatus = "Pending" | "Paid" | "Expired" | "Failed" | "Uncertain";
export type TicketIssuanceStatus = "Pending" | "Submitted" | "Verified" | "Failed";
export type IssuanceJobStatus = "Queued" | "AwaitingSignature" | "Submitted" | "Verified" | "Failed";

export interface EventRecord {
  id: string;
  numericEventId: string;
  organiserId: string;
  name: string;
  description: string;
  location: string;
  startTime: string;
  endTime: string;
  priceShannons: string;
  priceCkb: string;
  totalTickets: number;
  availableTickets: number;
  status: EventStatus;
  createdAt: number;
  updatedAt: number;
}

export interface TicketOrderRecord {
  id: string;
  eventId: string;
  eventName?: string;
  attendeeWallet: string;
  quantity: number;
  amountShannons: string;
  amountCkb: string;
  currency: string;
  status: OrderStatus;
  inventoryReserved: boolean;
  lateSettlement: boolean;
  expiresAt: number;
  createdAt: number;
  paidAt: number | null;
  payment?: PaymentRecord | null;
  issuanceJob?: IssuanceJobRecord | null;
  ticket?: TicketRecord | null;
}

export interface PaymentRecord {
  id: string;
  orderKind: "ticket" | "merchant";
  orderId: string;
  receiverNode: string;
  invoice: string;
  paymentHash: string;
  amountShannons: string;
  amountCkb: string;
  currency: string;
  status: PaymentRecordStatus;
  idempotencyKey: string | null;
  feeShannons: string | null;
  failedError: string | null;
  expiresAt: number;
  createdAt: number;
  verifiedAt: number | null;
}

export interface TicketRecord {
  id: string;
  orderId: string;
  eventId: string;
  eventName?: string;
  eventLocation?: string;
  eventStartTime?: string;
  numericEventId?: string;
  ownerWallet: string;
  sporeId: string | null;
  stateTypeId: string | null;
  mintTxHash: string | null;
  issuanceStatus: TicketIssuanceStatus;
  onchainVerified: boolean;
  checkedIn: boolean;
  checkedInAt: number | null;
  onchainCheckinTxHash: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface IssuanceJobRecord {
  id: string;
  orderId: string;
  eventId: string;
  attendeeWallet: string;
  issuerWallet: string | null;
  status: IssuanceJobStatus;
  txHash: string | null;
  sporeId: string | null;
  stateTypeId: string | null;
  attempts: number;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface CheckinChallengeRecord {
  id: string;
  ticketId: string;
  eventId: string;
  sporeId: string;
  ownerWallet: string;
  nonce: string;
  action: "checkin";
  message: string;
  hmac: string;
  expiresAt: number;
  consumed: boolean;
  createdAt: number;
}

export interface CheckinQrPayload {
  v: 1;
  challengeId: string;
  ticketId: string;
  eventId: string;
  sporeId: string;
  ownerWallet: string;
  nonce: string;
  action: "checkin";
  expiresAt: number;
  hmac: string;
  signature?: {
    signature: string;
    identity: string;
    signType: string;
  };
}

export interface CheckinRecord {
  id: string;
  ticketId: string;
  eventId: string;
  challengeId: string;
  verifiedBy: string;
  authMethod: "wallet_signature" | "challenge_hmac";
  mode: "offchain" | "onchain";
  onchainTxHash: string | null;
  checkedInAt: number;
}

export interface MerchantOrderRecord {
  id: string;
  eventId: string | null;
  productName: string;
  amountShannons: string;
  amountCkb: string;
  currency: string;
  receiverNode: string;
  status: OrderStatus;
  fulfilled: boolean;
  expiresAt: number;
  createdAt: number;
  paidAt: number | null;
  fulfilledAt: number | null;
  payment?: PaymentRecord | null;
}

export interface RevenueSummary {
  ticketPaidCount: number;
  ticketRevenueShannons: string;
  ticketRevenueCkb: string;
  merchantPaidCount: number;
  merchantRevenueShannons: string;
  merchantRevenueCkb: string;
  sharedReceiverNote: string;
}

export interface SystemHealthResponse {
  ok: boolean;
  timestamp: string;
  backend: { ok: boolean; host: string; port: number };
  database: { ok: boolean; path: string; migrationsApplied: string[] };
  ckb: {
    ok: boolean;
    network: string;
    rpcUrl: string;
    tipBlockNumber: string | null;
    ticketStateContractCodeHash: string;
    error?: string;
  };
  fiber: {
    ok: boolean;
    payerNode: string;
    receiverNode: string;
    nodes: Array<{
      name: string;
      online: boolean;
      version?: string;
      pubkey?: string;
      peersCount?: number;
      channelsCount?: number;
      readyChannelsCount?: number;
      outboundLiquidityCkb?: string;
      outboundLiquidityShannons?: string;
      error?: string;
    }>;
    multiHopReady: boolean;
  };
}
