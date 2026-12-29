import type {
  CheckinChallengeRecord,
  CheckinQrPayload,
  CheckinRecord,
  EventRecord,
  IssuanceJobRecord,
  MerchantOrderRecord,
  RevenueSummary,
  SystemHealthResponse,
  TicketOrderRecord,
  TicketRecord,
  UserRole,
} from "@shared/types";
import type { OnchainTicketVerification, TicketStateContractInfo } from "@ckb/index";

async function request<T>(
  path: string,
  role: UserRole,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set("Content-Type", "application/json");
  headers.set("x-demo-role", role);

  const res = await fetch(path, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status} on ${path}`);
  }
  return data;
}

export const api = {
  getHealth(role: UserRole) {
    return request<SystemHealthResponse>("/api/health", role);
  },

  getContractInfo(role: UserRole) {
    return request<{ contract: TicketStateContractInfo }>("/api/contract-info", role);
  },

  getRevenue(role: UserRole) {
    return request<{ revenue: RevenueSummary }>("/api/revenue", role);
  },

  // Events
  listEvents(role: UserRole, publishedOnly = false) {
    const q = publishedOnly ? "?published=true" : "";
    return request<{ events: EventRecord[] }>(`/api/events${q}`, role);
  },

  createEvent(
    role: UserRole,
    body: {
      name: string;
      description: string;
      location: string;
      startTime: string;
      endTime: string;
      priceCkb: string;
      totalTickets: number;
    }
  ) {
    return request<{ event: EventRecord }>("/api/events", role, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  updateDraftEvent(
    role: UserRole,
    eventId: string,
    body: Partial<{
      name: string;
      description: string;
      location: string;
      startTime: string;
      endTime: string;
      priceCkb: string;
      totalTickets: number;
    }>
  ) {
    return request<{ event: EventRecord }>(`/api/events/${eventId}`, role, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  },

  publishEvent(role: UserRole, eventId: string) {
    return request<{ event: EventRecord }>(`/api/events/${eventId}/publish`, role, {
      method: "POST",
    });
  },

  // Ticket Orders
  listOrders(role: UserRole, eventId?: string) {
    const q = eventId ? `?eventId=${encodeURIComponent(eventId)}` : "";
    return request<{ orders: TicketOrderRecord[] }>(`/api/orders${q}`, role);
  },

  createOrder(role: UserRole, body: { eventId: string; attendeeWallet: string }) {
    return request<{ order: TicketOrderRecord }>("/api/orders", role, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  payOrderWithTestnetNode(role: UserRole, orderId: string) {
    return request<{
      order: TicketOrderRecord;
      paymentResult: {
        paymentHash: string;
        status: string;
        feeCkb: string;
        idempotentReplay: boolean;
        failedError?: string | null;
      };
    }>(`/api/orders/${orderId}/pay-testnet`, role, { method: "POST" });
  },

  verifyOrder(role: UserRole, orderId: string) {
    return request<{ order: TicketOrderRecord }>(`/api/orders/${orderId}/verify`, role, {
      method: "POST",
    });
  },

  // Issuance & Tickets
  listTickets(role: UserRole, filters?: { eventId?: string; ownerWallet?: string }) {
    const params = new URLSearchParams();
    if (filters?.eventId) params.set("eventId", filters.eventId);
    if (filters?.ownerWallet) params.set("ownerWallet", filters.ownerWallet);
    const q = params.toString() ? `?${params.toString()}` : "";
    return request<{ tickets: TicketRecord[] }>(`/api/tickets${q}`, role);
  },

  prepareIssuance(role: UserRole, orderId: string) {
    return request<{
      job: IssuanceJobRecord;
      numericEventId: string;
      eventName: string;
      canSubmitNewTx: boolean;
    }>(`/api/orders/${orderId}/issuance/prepare`, role, { method: "POST" });
  },

  submitIssuance(
    role: UserRole,
    orderId: string,
    body: {
      issuerWallet: string;
      txHash: string;
      sporeId: string;
      stateTypeId: string;
    }
  ) {
    return request<{ job: IssuanceJobRecord; ticket: TicketRecord }>(
      `/api/orders/${orderId}/issuance/submit`,
      role,
      { method: "POST", body: JSON.stringify(body) }
    );
  },

  verifyIssuance(role: UserRole, orderId: string) {
    return request<{
      job: IssuanceJobRecord;
      ticket: TicketRecord;
      verification: OnchainTicketVerification;
    }>(`/api/orders/${orderId}/issuance/verify`, role, { method: "POST" });
  },

  // Check-in
  createCheckinChallenge(role: UserRole, ticketId: string, walletAddress?: string) {
    return request<{ challenge: CheckinChallengeRecord; qrPayload: CheckinQrPayload }>(
      `/api/tickets/${ticketId}/checkin-challenge`,
      role,
      {
        method: "POST",
        body: JSON.stringify({ walletAddress }),
      }
    );
  },

  verifyCheckin(
    role: UserRole,
    body: { eventId: string; payload: string | CheckinQrPayload; requireWalletSignature?: boolean }
  ) {
    return request<{ checkin: CheckinRecord; ticket: TicketRecord }>("/api/checkins/verify", role, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  recordOnchainCheckin(role: UserRole, ticketId: string, txHash: string) {
    return request<{ ticket: TicketRecord }>(`/api/tickets/${ticketId}/onchain-checkin`, role, {
      method: "POST",
      body: JSON.stringify({ txHash }),
    });
  },

  listCheckins(role: UserRole, eventId?: string) {
    const q = eventId ? `?eventId=${encodeURIComponent(eventId)}` : "";
    return request<{ checkins: CheckinRecord[] }>(`/api/checkins${q}`, role);
  },

  // Merchant
  listMerchantProducts(role: UserRole) {
    return request<{ products: Array<{ name: string; priceCkb: string }> }>(
      "/api/merchant/products",
      role
    );
  },

  listMerchantOrders(role: UserRole) {
    return request<{ orders: MerchantOrderRecord[] }>("/api/merchant/orders", role);
  },

  createMerchantOrder(
    role: UserRole,
    body: { productName: string; amountCkb: string; eventId?: string }
  ) {
    return request<{ order: MerchantOrderRecord }>("/api/merchant/orders", role, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  payMerchantOrderWithTestnetNode(role: UserRole, orderId: string) {
    return request<{
      order: MerchantOrderRecord;
      paymentResult: {
        paymentHash: string;
        status: string;
        feeCkb: string;
        idempotentReplay: boolean;
        failedError?: string | null;
      };
    }>(`/api/merchant/orders/${orderId}/pay-testnet`, role, { method: "POST" });
  },

  verifyMerchantOrder(role: UserRole, orderId: string) {
    return request<{ order: MerchantOrderRecord }>(
      `/api/merchant/orders/${orderId}/verify`,
      role,
      { method: "POST" }
    );
  },

  fulfillMerchantOrder(role: UserRole, orderId: string) {
    return request<{ order: MerchantOrderRecord }>(
      `/api/merchant/orders/${orderId}/fulfill`,
      role,
      { method: "POST" }
    );
  },
};
