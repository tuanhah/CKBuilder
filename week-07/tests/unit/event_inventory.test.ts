import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppDatabase } from "../../apps/backend/src/db.js";
import { EventService } from "../../apps/backend/src/services/eventService.js";
import { TicketOrderService } from "../../apps/backend/src/services/ticketOrderService.js";
import { FiberPaymentService, FiberRpcClient } from "../../packages/fiber/src/index.js";
import { MockFiberPairTransport } from "../helpers/mockFiber.js";

const SAMPLE_WALLET = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgzpexytxe6t2pyzuut4qz07cl4es8hyqq3np2yp";

function createTestEnv(nowFn: () => number) {
  const appDb = new AppDatabase(":memory:");
  appDb.migrate();
  appDb.seedDemoUsers();
  const eventService = new EventService(appDb, nowFn);
  const mockFiber = new MockFiberPairTransport(() => Math.floor(nowFn() / 1000));
  const orderService = new TicketOrderService({
    appDb,
    eventService,
    receiverPayments: new FiberPaymentService(new FiberRpcClient(mockFiber.receiverTransport()), nowFn),
    payerPayments: new FiberPaymentService(new FiberRpcClient(mockFiber.payerTransport()), nowFn),
    receiverNodeName: "charlie",
    defaultExpirySeconds: 300,
    nowFn,
  });
  return { appDb, eventService, orderService, mockFiber };
}

describe("Unit — Event Management & Inventory [SQLite]", () => {
  it("01. Creates a Draft event, allows Draft edits, publishes, and blocks post-publish edits", () => {
    const now = 1_800_000_000_000;
    const { appDb, eventService } = createTestEnv(() => now);
    try {
      const draft = eventService.createEvent({
        name: "CKB Builder Meetup",
        description: "Testnet workshop",
        location: "Hanoi",
        startTime: "2027-01-15T10:00:00.000Z",
        endTime: "2027-01-15T13:00:00.000Z",
        priceCkb: "10",
        totalTickets: 20,
      });
      assert.equal(draft.status, "Draft");
      assert.equal(draft.availableTickets, 20);
      assert.equal(draft.priceShannons, "1000000000");

      const updated = eventService.updateDraftEvent(draft.id, { priceCkb: "12", totalTickets: 25 });
      assert.equal(updated.priceCkb, "12");
      assert.equal(updated.availableTickets, 25);

      const published = eventService.publishEvent(draft.id);
      assert.equal(published.status, "Published");
      assert.equal(eventService.listEvents(true).length, 1);

      assert.throws(() => eventService.updateDraftEvent(draft.id, { name: "Edited" }), /Only Draft/);
    } finally {
      appDb.close();
    }
  });

  it("02. Rejects invalid ticket price, invalid quantity, or invalid time range", () => {
    const { appDb, eventService } = createTestEnv(() => 1_800_000_000_000);
    try {
      assert.throws(
        () =>
          eventService.createEvent({
            name: "Bad Price",
            location: "Hanoi",
            startTime: "2027-01-15T10:00:00.000Z",
            endTime: "2027-01-15T12:00:00.000Z",
            priceCkb: "0",
            totalTickets: 10,
          }),
        /greater than 0/
      );
      assert.throws(
        () =>
          eventService.createEvent({
            name: "Bad Qty",
            location: "Hanoi",
            startTime: "2027-01-15T10:00:00.000Z",
            endTime: "2027-01-15T12:00:00.000Z",
            priceCkb: "10",
            totalTickets: 0,
          }),
        /positive integer/
      );
      assert.throws(
        () =>
          eventService.createEvent({
            name: "Bad Time",
            location: "Hanoi",
            startTime: "2027-01-15T14:00:00.000Z",
            endTime: "2027-01-15T12:00:00.000Z",
            priceCkb: "10",
            totalTickets: 10,
          }),
        /after start_time/
      );
    } finally {
      appDb.close();
    }
  });

  it("03. Prevents overselling under concurrent ticket reservations", async () => {
    const { appDb, eventService, orderService } = createTestEnv(() => 1_800_000_000_000);
    try {
      const ev = eventService.createEvent({
        name: "Limited Capacity Meetup",
        location: "Hanoi",
        startTime: "2027-01-15T10:00:00.000Z",
        endTime: "2027-01-15T12:00:00.000Z",
        priceCkb: "10",
        totalTickets: 3,
      });
      eventService.publishEvent(ev.id);

      const attempts = await Promise.allSettled(
        Array.from({ length: 8 }, () =>
          orderService.createTicketOrder({ eventId: ev.id, attendeeWallet: SAMPLE_WALLET })
        )
      );

      const succeeded = attempts.filter((a) => a.status === "fulfilled");
      const failed = attempts.filter((a) => a.status === "rejected");
      assert.equal(succeeded.length, 3);
      assert.equal(failed.length, 5);
      assert.equal(eventService.getEvent(ev.id)!.availableTickets, 0);
    } finally {
      appDb.close();
    }
  });

  it("04. Releases expired unpaid reservations back into available inventory", async () => {
    let now = 1_800_000_000_000;
    const { appDb, eventService, orderService } = createTestEnv(() => now);
    try {
      const ev = eventService.createEvent({
        name: "Expiry Release Test",
        location: "Hanoi",
        startTime: "2027-01-15T10:00:00.000Z",
        endTime: "2027-01-15T12:00:00.000Z",
        priceCkb: "10",
        totalTickets: 2,
      });
      eventService.publishEvent(ev.id);

      const order = await orderService.createTicketOrder({
        eventId: ev.id,
        attendeeWallet: SAMPLE_WALLET,
        expirySeconds: 60,
      });
      assert.equal(eventService.getEvent(ev.id)!.availableTickets, 1);

      now += 120_000;
      const released = eventService.releaseExpiredReservations();
      assert.equal(released, 1);
      assert.equal(eventService.getEvent(ev.id)!.availableTickets, 2);
      assert.equal(orderService.getOrder(order.id)!.status, "Expired");
    } finally {
      appDb.close();
    }
  });
});
