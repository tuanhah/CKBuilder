import cors from "cors";
import express, { type Express } from "express";
import { DEPLOYED_TICKET_STATE_CONTRACT } from "../../../packages/ckb/src/index.js";
import { attachDemoRole, requireRole, type RequestWithRole } from "./auth.js";
import type { AppDatabase } from "./db.js";
import type { CheckinService } from "./services/checkinService.js";
import type { EventService } from "./services/eventService.js";
import type { HealthService } from "./services/healthService.js";
import type { IssuanceService } from "./services/issuanceService.js";
import { DEFAULT_MERCHANT_PRODUCTS, type MerchantService } from "./services/merchantService.js";
import type { TicketOrderService } from "./services/ticketOrderService.js";

export interface AppServices {
  appDb: AppDatabase;
  healthService: HealthService;
  eventService: EventService;
  ticketOrderService: TicketOrderService;
  issuanceService: IssuanceService;
  checkinService: CheckinService;
  merchantService: MerchantService;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createApp(services: AppServices): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "256kb" }));
  app.use(attachDemoRole);

  // --- Exercise 01: Health, Contract Info & Revenue ---
  app.get("/api/health", async (_req, res) => {
    try {
      const health = await services.healthService.getHealth();
      res.json(health);
    } catch (err) {
      res.status(500).json({ ok: false, error: errorMessage(err) });
    }
  });

  app.get("/api/contract-info", (_req, res) => {
    res.json({ contract: DEPLOYED_TICKET_STATE_CONTRACT });
  });

  app.get("/api/revenue", requireRole("organiser", "merchant"), (_req, res) => {
    res.json({ revenue: services.merchantService.getRevenueSummary() });
  });

  // --- Exercise 02: Event Management ---
  app.get("/api/events", (req: RequestWithRole, res) => {
    services.eventService.releaseExpiredReservations();
    const publishedOnly = req.query.published === "true" || req.demoRole === "attendee";
    res.json({ events: services.eventService.listEvents(publishedOnly) });
  });

  app.get("/api/events/:eventId", (req, res) => {
    services.eventService.releaseExpiredReservations();
    const event = services.eventService.getEvent(req.params.eventId);
    if (!event) {
      res.status(404).json({ error: `Event not found: ${req.params.eventId}` });
      return;
    }
    res.json({ event });
  });

  app.post("/api/events", requireRole("organiser"), (req: RequestWithRole, res) => {
    try {
      const event = services.eventService.createEvent({
        name: String(req.body?.name ?? ""),
        description: String(req.body?.description ?? ""),
        location: String(req.body?.location ?? ""),
        startTime: String(req.body?.startTime ?? ""),
        endTime: String(req.body?.endTime ?? ""),
        priceCkb: req.body?.priceCkb,
        totalTickets: Number(req.body?.totalTickets),
        organiserId: req.demoUserId,
      });
      res.status(201).json({ event });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  app.patch("/api/events/:eventId", requireRole("organiser"), (req: RequestWithRole, res) => {
    try {
      const event = services.eventService.updateDraftEvent(String(req.params.eventId), {
        name: req.body?.name,
        description: req.body?.description,
        location: req.body?.location,
        startTime: req.body?.startTime,
        endTime: req.body?.endTime,
        priceCkb: req.body?.priceCkb,
        totalTickets: req.body?.totalTickets !== undefined ? Number(req.body.totalTickets) : undefined,
      });
      res.json({ event });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/events/:eventId/publish", requireRole("organiser"), (req: RequestWithRole, res) => {
    try {
      const event = services.eventService.publishEvent(String(req.params.eventId));
      res.json({ event });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/events/:eventId/status", requireRole("organiser"), (req: RequestWithRole, res) => {
    try {
      const status = req.body?.status;
      if (status !== "Closed" && status !== "Cancelled") {
        res.status(400).json({ error: "Status must be 'Closed' or 'Cancelled'." });
        return;
      }
      const event = services.eventService.updateEventStatus(String(req.params.eventId), status);
      res.json({ event });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // --- Exercise 03: Ticket Purchase & Fiber Settlement ---
  app.get("/api/orders", (req, res) => {
    services.eventService.releaseExpiredReservations();
    const eventId = typeof req.query.eventId === "string" ? req.query.eventId : undefined;
    res.json({ orders: services.ticketOrderService.listOrders(eventId) });
  });

  app.get("/api/orders/:orderId", (req, res) => {
    const order = services.ticketOrderService.getOrder(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: `Order not found: ${req.params.orderId}` });
      return;
    }
    res.json({ order });
  });

  app.post("/api/orders", requireRole("attendee", "organiser"), async (req: RequestWithRole, res) => {
    try {
      const order = await services.ticketOrderService.createTicketOrder({
        eventId: String(req.body?.eventId ?? ""),
        attendeeWallet: String(req.body?.attendeeWallet ?? ""),
        expirySeconds: req.body?.expirySeconds ? Number(req.body.expirySeconds) : undefined,
      });
      res.status(201).json({ order });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  app.post(
    "/api/orders/:orderId/pay-testnet",
    requireRole("attendee", "organiser"),
    async (req: RequestWithRole, res) => {
      try {
        const result = await services.ticketOrderService.payWithTestnetNode(String(req.params.orderId));
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: errorMessage(err) });
      }
    }
  );

  app.post("/api/orders/:orderId/verify", async (req, res) => {
    try {
      const claimedPaymentHash =
        typeof req.body?.paymentHash === "string" ? req.body.paymentHash : undefined;
      const order = await services.ticketOrderService.verifyOrderSettlement(
        req.params.orderId,
        claimedPaymentHash
      );
      res.json({ order });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // --- Exercise 04: Digital Ticket Issuance (CKB Spore + ticket-state) ---
  app.get("/api/tickets", (req, res) => {
    const eventId = typeof req.query.eventId === "string" ? req.query.eventId : undefined;
    const ownerWallet =
      typeof req.query.ownerWallet === "string" ? req.query.ownerWallet : undefined;
    res.json({ tickets: services.issuanceService.listTickets({ eventId, ownerWallet }) });
  });

  app.get("/api/tickets/:ticketId", (req, res) => {
    const ticket = services.issuanceService.getTicketById(req.params.ticketId);
    if (!ticket) {
      res.status(404).json({ error: `Ticket not found: ${req.params.ticketId}` });
      return;
    }
    res.json({ ticket });
  });

  app.post(
    "/api/orders/:orderId/issuance/prepare",
    requireRole("organiser"),
    (req: RequestWithRole, res) => {
      try {
        const data = services.issuanceService.prepareIssuanceJob(String(req.params.orderId));
        res.json(data);
      } catch (err) {
        res.status(400).json({ error: errorMessage(err) });
      }
    }
  );

  app.post(
    "/api/orders/:orderId/issuance/submit",
    requireRole("organiser"),
    (req: RequestWithRole, res) => {
      try {
        const data = services.issuanceService.recordSubmittedIssuance({
          orderId: String(req.params.orderId),
          issuerWallet: String(req.body?.issuerWallet ?? ""),
          txHash: String(req.body?.txHash ?? ""),
          sporeId: String(req.body?.sporeId ?? ""),
          stateTypeId: String(req.body?.stateTypeId ?? ""),
        });
        res.json(data);
      } catch (err) {
        res.status(400).json({ error: errorMessage(err) });
      }
    }
  );

  app.post("/api/orders/:orderId/issuance/verify", async (req, res) => {
    try {
      const data = await services.issuanceService.verifyIssuanceOnChain(req.params.orderId);
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  // --- Exercise 05: QR Check-in ---
  app.post(
    "/api/tickets/:ticketId/checkin-challenge",
    requireRole("attendee", "organiser"),
    (req: RequestWithRole, res) => {
      try {
        const requesterWallet =
          typeof req.body?.walletAddress === "string" ? req.body.walletAddress : undefined;
        const data = services.checkinService.createChallenge(
          String(req.params.ticketId),
          requesterWallet
        );
        res.json(data);
      } catch (err) {
        res.status(400).json({ error: errorMessage(err) });
      }
    }
  );

  app.post("/api/checkins/verify", requireRole("organiser"), async (req: RequestWithRole, res) => {
    try {
      const expectedEventId = String(req.body?.eventId ?? "");
      if (!expectedEventId) {
        res.status(400).json({ error: "eventId is required." });
        return;
      }
      const data = await services.checkinService.verifyAndCheckIn({
        expectedEventId,
        rawPayload: req.body?.payload,
        requireWalletSignature: Boolean(req.body?.requireWalletSignature),
        verifiedBy: req.demoUserId,
        skipLiveOnchainCheck: Boolean(req.body?.skipLiveOnchainCheck),
      });
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  app.post(
    "/api/tickets/:ticketId/onchain-checkin",
    requireRole("organiser"),
    async (req: RequestWithRole, res) => {
      try {
        const ticket = await services.checkinService.recordOnchainCheckin(
          String(req.params.ticketId),
          String(req.body?.txHash ?? "")
        );
        res.json({ ticket });
      } catch (err) {
        res.status(400).json({ error: errorMessage(err) });
      }
    }
  );

  app.get("/api/checkins", requireRole("organiser"), (req: RequestWithRole, res) => {
    const eventId = typeof req.query.eventId === "string" ? req.query.eventId : undefined;
    res.json({ checkins: services.checkinService.listCheckins(eventId) });
  });

  // --- Exercise 06: On-site Merchant Payments ---
  app.get("/api/merchant/products", (_req, res) => {
    res.json({ products: DEFAULT_MERCHANT_PRODUCTS });
  });

  app.get("/api/merchant/orders", requireRole("merchant", "organiser"), (_req, res) => {
    res.json({ orders: services.merchantService.listMerchantOrders() });
  });

  app.post("/api/merchant/orders", requireRole("merchant"), async (req: RequestWithRole, res) => {
    try {
      const order = await services.merchantService.createMerchantOrder({
        productName: String(req.body?.productName ?? ""),
        amountCkb: req.body?.amountCkb,
        eventId: typeof req.body?.eventId === "string" && req.body.eventId ? req.body.eventId : null,
        expirySeconds: req.body?.expirySeconds ? Number(req.body.expirySeconds) : undefined,
      });
      res.status(201).json({ order });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  app.post(
    "/api/merchant/orders/:orderId/pay-testnet",
    requireRole("merchant", "attendee"),
    async (req: RequestWithRole, res) => {
      try {
        const data = await services.merchantService.payWithTestnetNode(String(req.params.orderId));
        res.json(data);
      } catch (err) {
        res.status(400).json({ error: errorMessage(err) });
      }
    }
  );

  app.post("/api/merchant/orders/:orderId/verify", async (req, res) => {
    try {
      const claimedPaymentHash =
        typeof req.body?.paymentHash === "string" ? req.body.paymentHash : undefined;
      const order = await services.merchantService.verifyMerchantSettlement(
        req.params.orderId,
        claimedPaymentHash
      );
      res.json({ order });
    } catch (err) {
      res.status(400).json({ error: errorMessage(err) });
    }
  });

  app.post(
    "/api/merchant/orders/:orderId/fulfill",
    requireRole("merchant"),
    async (req: RequestWithRole, res) => {
      try {
        const order = await services.merchantService.fulfillMerchantOrder(
          String(req.params.orderId)
        );
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: errorMessage(err) });
      }
    }
  );

  return app;
}
