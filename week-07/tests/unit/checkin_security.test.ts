import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ccc } from "@ckb-ccc/core";
import { AppDatabase } from "../../apps/backend/src/db.js";
import { CheckinService } from "../../apps/backend/src/services/checkinService.js";
import { EventService } from "../../apps/backend/src/services/eventService.js";
import { IssuanceService } from "../../apps/backend/src/services/issuanceService.js";
import { TicketOrderService } from "../../apps/backend/src/services/ticketOrderService.js";
import { FiberPaymentService, FiberRpcClient } from "../../packages/fiber/src/index.js";
import { MockCkbVerifier, MockFiberPairTransport } from "../helpers/mockFiber.js";

async function setupVerifiedTicket(nowFn: () => number) {
  const client = new ccc.ClientPublicTestnet();
  const signer = new ccc.SignerCkbPrivateKey(client, "0x" + "11".repeat(32));
  const ownerWallet = await signer.getRecommendedAddress();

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
    nowFn,
  });

  const verifier = new MockCkbVerifier();
  verifier.signatureVerifier = async ({ message, expectedOwnerWallet, signature }) => {
    const sig = new ccc.Signature(
      signature.signature,
      signature.identity,
      signature.signType as ccc.SignerSignType
    );
    const valid = await ccc.Signer.verifyMessage(message, sig);
    if (!valid) return false;
    const expectedAddr = await ccc.Address.fromString(expectedOwnerWallet, client);
    const pubkeyHash20 = ccc.hashCkb(sig.identity).slice(0, 42).toLowerCase();
    return expectedAddr.script.args.toLowerCase() === pubkeyHash20;
  };

  const issuanceService = new IssuanceService({ appDb, orderService, verifier, nowFn });
  const checkinService = new CheckinService({
    appDb,
    issuanceService,
    verifier,
    hmacSecret: "test-checkin-secret",
    challengeTtlSeconds: 120,
    nowFn,
  });

  const ev1 = eventService.publishEvent(
    eventService.createEvent({
      name: "CKB Builder Meetup",
      location: "Hanoi",
      startTime: "2027-01-15T10:00:00.000Z",
      endTime: "2027-01-15T12:00:00.000Z",
      priceCkb: "10",
      totalTickets: 10,
    }).id
  );
  const ev2 = eventService.publishEvent(
    eventService.createEvent({
      name: "Other Event",
      location: "HCMC",
      startTime: "2027-02-15T10:00:00.000Z",
      endTime: "2027-02-15T12:00:00.000Z",
      priceCkb: "10",
      totalTickets: 10,
    }).id
  );

  const ord = await orderService.createTicketOrder({ eventId: ev1.id, attendeeWallet: ownerWallet });
  await orderService.payWithTestnetNode(ord.id);
  issuanceService.recordSubmittedIssuance({
    orderId: ord.id,
    issuerWallet: ownerWallet,
    txHash: "0x" + "aa".repeat(32),
    sporeId: "0x" + "bb".repeat(32),
    stateTypeId: "0x" + "cc".repeat(32),
  });
  const verified = await issuanceService.verifyIssuanceOnChain(ord.id);

  return { appDb, signer, ownerWallet, ev1, ev2, ticket: verified.ticket, checkinService };
}

describe("Unit — QR Check-in Security & Concurrency [SQLite + CCC Signature]", () => {
  it("01. Accepts valid wallet-signed check-in challenge and rejects duplicate check-in", async () => {
    const now = 1_800_000_000_000;
    const env = await setupVerifiedTicket(() => now);
    try {
      const { challenge, qrPayload } = env.checkinService.createChallenge(env.ticket.id, env.ownerWallet);
      const sig = await env.signer.signMessage(challenge.message);
      const signedPayload = {
        ...qrPayload,
        signature: { signature: sig.signature, identity: sig.identity, signType: sig.signType },
      };

      const res = await env.checkinService.verifyAndCheckIn({
        expectedEventId: env.ev1.id,
        rawPayload: JSON.stringify(signedPayload),
        requireWalletSignature: true,
      });
      assert.equal(res.ticket.checkedIn, true);
      assert.equal(res.checkin.authMethod, "wallet_signature");
      assert.equal(res.checkin.mode, "offchain");

      // Duplicate replay of same QR must fail
      await assert.rejects(
        () =>
          env.checkinService.verifyAndCheckIn({
            expectedEventId: env.ev1.id,
            rawPayload: JSON.stringify(signedPayload),
            requireWalletSignature: true,
          }),
        /Replay rejected|Duplicate check-in/
      );
    } finally {
      env.appDb.close();
    }
  });

  it("02. Rejects static ticket IDs, wrong events, invalid tickets, and expired challenges", async () => {
    let now = 1_800_000_000_000;
    const env = await setupVerifiedTicket(() => now);
    try {
      // Static ticket ID rejected
      await assert.rejects(
        () => env.checkinService.verifyAndCheckIn({ expectedEventId: env.ev1.id, rawPayload: env.ticket.id }),
        /static ticket ID/
      );

      const { qrPayload } = env.checkinService.createChallenge(env.ticket.id, env.ownerWallet);

      // Wrong event rejected
      await assert.rejects(
        () =>
          env.checkinService.verifyAndCheckIn({
            expectedEventId: env.ev2.id,
            rawPayload: JSON.stringify(qrPayload),
          }),
        /Wrong event/
      );

      // Forged/unknown challenge rejected
      await assert.rejects(
        () =>
          env.checkinService.verifyAndCheckIn({
            expectedEventId: env.ev1.id,
            rawPayload: JSON.stringify({ ...qrPayload, challengeId: "CHG-FAKE0000" }),
          }),
        /Unknown check-in challenge/
      );

      // Expired challenge rejected
      now += 180_000;
      await assert.rejects(
        () =>
          env.checkinService.verifyAndCheckIn({
            expectedEventId: env.ev1.id,
            rawPayload: JSON.stringify(qrPayload),
          }),
        /expired/
      );
    } finally {
      env.appDb.close();
    }
  });

  it("03. Prevents concurrent check-in attempts from both succeeding", async () => {
    const env = await setupVerifiedTicket(() => 1_800_000_000_000);
    try {
      const c1 = env.checkinService.createChallenge(env.ticket.id, env.ownerWallet);
      const c2 = env.checkinService.createChallenge(env.ticket.id, env.ownerWallet);

      const results = await Promise.allSettled([
        env.checkinService.verifyAndCheckIn({
          expectedEventId: env.ev1.id,
          rawPayload: c1.qrPayload,
        }),
        env.checkinService.verifyAndCheckIn({
          expectedEventId: env.ev1.id,
          rawPayload: c2.qrPayload,
        }),
      ]);

      const ok = results.filter((r) => r.status === "fulfilled");
      const rej = results.filter((r) => r.status === "rejected");
      assert.equal(ok.length, 1);
      assert.equal(rej.length, 1);
      assert.equal(env.checkinService.listCheckins(env.ev1.id).length, 1);
    } finally {
      env.appDb.close();
    }
  });
});
