import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppDatabase } from "../../apps/backend/src/db.js";
import { EventService } from "../../apps/backend/src/services/eventService.js";
import { MerchantService } from "../../apps/backend/src/services/merchantService.js";
import { TicketOrderService } from "../../apps/backend/src/services/ticketOrderService.js";
import { FiberPaymentService, FiberRpcClient } from "../../packages/fiber/src/index.js";
import { MockFiberPairTransport } from "../helpers/mockFiber.js";

const SAMPLE_WALLET = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgzpexytxe6t2pyzuut4qz07cl4es8hyqq3np2yp";

describe("Unit — On-site Merchant Payments & Separate Revenue [MOCKED FIBER RPC + SQLite]", () => {
  it("01. Creates merchant order, verifies settlement, blocks duplicate fulfilment, and separates revenue", async () => {
    const now = 1_800_000_000_000;
    const appDb = new AppDatabase(":memory:");
    appDb.migrate();
    appDb.seedDemoUsers();

    const mockFiber = new MockFiberPairTransport(() => Math.floor(now / 1000));
    const receiverPayments = new FiberPaymentService(new FiberRpcClient(mockFiber.receiverTransport()), () => now);
    const payerPayments = new FiberPaymentService(new FiberRpcClient(mockFiber.payerTransport()), () => now);
    const eventService = new EventService(appDb, () => now);
    const ticketOrders = new TicketOrderService({
      appDb,
      eventService,
      receiverPayments,
      payerPayments,
      receiverNodeName: "charlie",
      nowFn: () => now,
    });
    const merchantService = new MerchantService({
      appDb,
      receiverPayments,
      payerPayments,
      receiverNodeName: "charlie",
      nowFn: () => now,
    });

    try {
      // 1 paid ticket order (10 CKB)
      const ev = eventService.publishEvent(
        eventService.createEvent({
          name: "CKB Builder Meetup",
          location: "Hanoi",
          startTime: "2027-01-15T10:00:00.000Z",
          endTime: "2027-01-15T12:00:00.000Z",
          priceCkb: "10",
          totalTickets: 10,
        }).id
      );
      const tOrd = await ticketOrders.createTicketOrder({ eventId: ev.id, attendeeWallet: SAMPLE_WALLET });
      await ticketOrders.payWithTestnetNode(tOrd.id);

      // 2 merchant orders: Coffee (5 CKB paid) + Water (2 CKB unpaid)
      const coffee = await merchantService.createMerchantOrder({ productName: "Coffee", amountCkb: "5", eventId: ev.id });
      const water = await merchantService.createMerchantOrder({ productName: "Water", amountCkb: "2", eventId: ev.id });

      // Cannot fulfill unpaid order
      await assert.rejects(() => merchantService.fulfillMerchantOrder(coffee.id), /must be Paid/);

      // Pay Coffee and verify
      const paid = await merchantService.payWithTestnetNode(coffee.id);
      assert.equal(paid.order.status, "Paid");

      // Fulfill once, reject duplicate fulfilment
      const fulfilled = await merchantService.fulfillMerchantOrder(coffee.id);
      assert.equal(fulfilled.fulfilled, true);
      await assert.rejects(() => merchantService.fulfillMerchantOrder(coffee.id), /Duplicate merchant fulfilment/);

      // Merchant payment must NOT create a ticket row
      const ticketCount = (appDb.db.prepare("SELECT COUNT(*) as c FROM tickets").get() as { c: number }).c;
      assert.equal(ticketCount, 0);

      // Revenue must separate ticket (10 CKB) from merchant (5 CKB; unpaid 2 CKB Water excluded)
      const rev = merchantService.getRevenueSummary();
      assert.equal(rev.ticketPaidCount, 1);
      assert.equal(rev.ticketRevenueCkb, "10");
      assert.equal(rev.merchantPaidCount, 1);
      assert.equal(rev.merchantRevenueCkb, "5");
      assert.equal(water.status, "Pending");
    } finally {
      appDb.close();
    }
  });
});
