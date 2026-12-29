import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import type { Express } from "express";
import { createApp } from "../../apps/backend/src/app.js";
import { loadConfig } from "../../apps/backend/src/config.js";
import { AppDatabase } from "../../apps/backend/src/db.js";
import { CheckinService } from "../../apps/backend/src/services/checkinService.js";
import { EventService } from "../../apps/backend/src/services/eventService.js";
import { HealthService } from "../../apps/backend/src/services/healthService.js";
import { IssuanceService } from "../../apps/backend/src/services/issuanceService.js";
import { MerchantService } from "../../apps/backend/src/services/merchantService.js";
import { TicketOrderService } from "../../apps/backend/src/services/ticketOrderService.js";
import { FiberPaymentService, FiberRpcClient } from "../../packages/fiber/src/index.js";
import { MockCkbVerifier, MockFiberPairTransport } from "../helpers/mockFiber.js";

const ATTENDEE_WALLET =
  "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgzpexytxe6t2pyzuut4qz07cl4es8hyqq3np2yp";

// Invokes Express routes directly in-process without binding a TCP port.
async function invokeApp(
  app: Express,
  method: string,
  url: string,
  options: { role?: string; body?: unknown } = {}
): Promise<{ status: number; json: unknown }> {
  const payload = options.body !== undefined ? Buffer.from(JSON.stringify(options.body), "utf8") : Buffer.alloc(0);
  const reqStream = Readable.from(payload.length > 0 ? [payload] : []);
  const req = Object.assign(reqStream, {
    method,
    url,
    headers: {
      "content-type": "application/json",
      "content-length": String(payload.length),
      ...(options.role ? { "x-demo-role": options.role } : {}),
    },
    socket: { remoteAddress: "127.0.0.1" },
    connection: { remoteAddress: "127.0.0.1" },
  }) as unknown as IncomingMessage;

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const headers = new Map<string, string | string[]>();
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      headersSent: false,
      setHeader(name: string, value: string | string[]) {
        headers.set(name.toLowerCase(), value);
      },
      getHeader(name: string) {
        return headers.get(name.toLowerCase());
      },
      removeHeader(name: string) {
        headers.delete(name.toLowerCase());
      },
      writeHead(code: number) {
        this.statusCode = code;
        return this;
      },
      write(chunk: Buffer | string) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return true;
      },
      end(chunk?: Buffer | string) {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        this.headersSent = true;
        const text = Buffer.concat(chunks).toString("utf8");
        (res as unknown as EventEmitter).emit("finish");
        try {
          resolve({ status: this.statusCode, json: text ? JSON.parse(text) : {} });
        } catch {
          resolve({ status: this.statusCode, json: text });
        }
        return this;
      },
    }) as unknown as ServerResponse;

    app(req as never, res as never, (err?: unknown) => {
      if (err) reject(err);
    });
  });
}

describe("Integration — Full MVP Express API & Role Authorization [SQLite + Mocked RPCs]", () => {
  it("01. Enforces server-side roles and completes all 6 exercise API flows end-to-end", async () => {
    const now = 1_800_000_000_000;
    const appDb = new AppDatabase(":memory:");
    appDb.migrate();
    appDb.seedDemoUsers();

    const mockFiber = new MockFiberPairTransport(() => Math.floor(now / 1000));
    const aliceClient = new FiberRpcClient(mockFiber.payerTransport());
    const bobClient = new FiberRpcClient(mockFiber.receiverTransport());
    const charlieClient = new FiberRpcClient(mockFiber.receiverTransport());

    const receiverPayments = new FiberPaymentService(charlieClient, () => now);
    const payerPayments = new FiberPaymentService(aliceClient, () => now);
    const verifier = new MockCkbVerifier();

    const eventService = new EventService(appDb, () => now);
    const ticketOrderService = new TicketOrderService({
      appDb,
      eventService,
      receiverPayments,
      payerPayments,
      receiverNodeName: "charlie",
      nowFn: () => now,
    });
    const issuanceService = new IssuanceService({
      appDb,
      orderService: ticketOrderService,
      verifier,
      nowFn: () => now,
    });
    const checkinService = new CheckinService({
      appDb,
      issuanceService,
      verifier,
      hmacSecret: "api-test-secret",
      nowFn: () => now,
    });
    const merchantService = new MerchantService({
      appDb,
      receiverPayments,
      payerPayments,
      receiverNodeName: "charlie",
      nowFn: () => now,
    });
    const config = { ...loadConfig(), databasePath: ":memory:" };
    const healthService = new HealthService({
      config,
      appDb,
      ckbVerifier: verifier,
      fiberClients: { alice: aliceClient, bob: bobClient, charlie: charlieClient },
    });

    const app = createApp({
      appDb,
      healthService,
      eventService,
      ticketOrderService,
      issuanceService,
      checkinService,
      merchantService,
    });

    try {
      // Ex01: Health
      const hRes = await invokeApp(app, "GET", "/api/health");
      assert.equal(hRes.status, 200);
      const health = hRes.json as { database: { ok: boolean }; ckb: { ok: boolean } };
      assert.equal(health.database.ok, true);
      assert.equal(health.ckb.ok, true);

      // Role check: attendee cannot create an event
      const forbiddenRes = await invokeApp(app, "POST", "/api/events", {
        role: "attendee",
        body: { name: "Unauthorized" },
      });
      assert.equal(forbiddenRes.status, 403);

      // Ex02: Organiser creates and publishes event
      const evRes = await invokeApp(app, "POST", "/api/events", {
        role: "organiser",
        body: {
          name: "CKB Builder Meetup",
          location: "Hanoi",
          startTime: "2027-01-15T10:00:00.000Z",
          endTime: "2027-01-15T12:00:00.000Z",
          priceCkb: "10",
          totalTickets: 20,
        },
      });
      assert.equal(evRes.status, 201);
      const { event } = evRes.json as { event: { id: string } };

      const pubRes = await invokeApp(app, "POST", `/api/events/${event.id}/publish`, {
        role: "organiser",
      });
      assert.equal(pubRes.status, 200);

      // Ex03: Attendee creates order and pays via Fiber node
      const ordRes = await invokeApp(app, "POST", "/api/orders", {
        role: "attendee",
        body: { eventId: event.id, attendeeWallet: ATTENDEE_WALLET },
      });
      assert.equal(ordRes.status, 201);
      const { order } = ordRes.json as { order: { id: string } };

      const payRes = await invokeApp(app, "POST", `/api/orders/${order.id}/pay-testnet`, {
        role: "attendee",
      });
      assert.equal(payRes.status, 200);
      const paidData = payRes.json as { order: { status: string } };
      assert.equal(paidData.order.status, "Paid");

      // Ex04: Organiser records submitted issuance tx and verifies on-chain
      const subRes = await invokeApp(app, "POST", `/api/orders/${order.id}/issuance/submit`, {
        role: "organiser",
        body: {
          issuerWallet: ATTENDEE_WALLET,
          txHash: "0x" + "ab".repeat(32),
          sporeId: "0x" + "cd".repeat(32),
          stateTypeId: "0x" + "ef".repeat(32),
        },
      });
      assert.equal(subRes.status, 200);

      const verRes = await invokeApp(app, "POST", `/api/orders/${order.id}/issuance/verify`, {
        role: "organiser",
      });
      assert.equal(verRes.status, 200);
      const { ticket } = verRes.json as { ticket: { id: string; onchainVerified: boolean } };
      assert.equal(ticket.onchainVerified, true);

      // Ex05: Attendee generates challenge, organiser checks in once, duplicate fails
      const chgRes = await invokeApp(app, "POST", `/api/tickets/${ticket.id}/checkin-challenge`, {
        role: "attendee",
        body: { walletAddress: ATTENDEE_WALLET },
      });
      assert.equal(chgRes.status, 200);
      const { qrPayload } = chgRes.json as { qrPayload: unknown };

      const chk1 = await invokeApp(app, "POST", "/api/checkins/verify", {
        role: "organiser",
        body: { eventId: event.id, payload: qrPayload },
      });
      assert.equal(chk1.status, 200);

      const chk2 = await invokeApp(app, "POST", "/api/checkins/verify", {
        role: "organiser",
        body: { eventId: event.id, payload: qrPayload },
      });
      assert.equal(chk2.status, 400);

      // Ex06: Merchant creates coffee order, pays, fulfills, checks separate revenue
      const mRes = await invokeApp(app, "POST", "/api/merchant/orders", {
        role: "merchant",
        body: { productName: "Coffee", amountCkb: "5", eventId: event.id },
      });
      assert.equal(mRes.status, 201);
      const { order: mOrder } = mRes.json as { order: { id: string } };

      const mPay = await invokeApp(app, "POST", `/api/merchant/orders/${mOrder.id}/pay-testnet`, {
        role: "merchant",
      });
      assert.equal(mPay.status, 200);

      const mFul = await invokeApp(app, "POST", `/api/merchant/orders/${mOrder.id}/fulfill`, {
        role: "merchant",
      });
      assert.equal(mFul.status, 200);

      const revRes = await invokeApp(app, "GET", "/api/revenue", { role: "organiser" });
      assert.equal(revRes.status, 200);
      const { revenue } = revRes.json as {
        revenue: { ticketRevenueCkb: string; merchantRevenueCkb: string };
      };
      assert.equal(revenue.ticketRevenueCkb, "10");
      assert.equal(revenue.merchantRevenueCkb, "5");
    } finally {
      appDb.close();
    }
  });
});
