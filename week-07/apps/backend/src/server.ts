import { TestnetCkbVerifier } from "../../../packages/ckb/src/index.js";
import { FiberPaymentService, FiberRpcClient } from "../../../packages/fiber/src/index.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { AppDatabase } from "./db.js";
import { CheckinService } from "./services/checkinService.js";
import { EventService } from "./services/eventService.js";
import { HealthService } from "./services/healthService.js";
import { IssuanceService } from "./services/issuanceService.js";
import { MerchantService } from "./services/merchantService.js";
import { TicketOrderService } from "./services/ticketOrderService.js";

async function main() {
  const config = loadConfig();
  const appDb = new AppDatabase(config.databasePath);
  const migrations = appDb.migrate();
  appDb.seedDemoUsers();

  const fiberClients = {
    alice: new FiberRpcClient(config.fiberRpcUrls.alice),
    bob: new FiberRpcClient(config.fiberRpcUrls.bob),
    charlie: new FiberRpcClient(config.fiberRpcUrls.charlie),
  };

  const receiverPayments = new FiberPaymentService(fiberClients[config.fiberReceiverNode]);
  const payerPayments = new FiberPaymentService(fiberClients[config.fiberPayerNode]);
  const ckbVerifier = new TestnetCkbVerifier(config.ckbRpcUrl);

  const eventService = new EventService(appDb);
  const ticketOrderService = new TicketOrderService({
    appDb,
    eventService,
    receiverPayments,
    payerPayments,
    receiverNodeName: config.fiberReceiverNode,
    defaultExpirySeconds: config.orderExpirySeconds,
  });
  const issuanceService = new IssuanceService({
    appDb,
    orderService: ticketOrderService,
    verifier: ckbVerifier,
  });
  const checkinService = new CheckinService({
    appDb,
    issuanceService,
    verifier: ckbVerifier,
    hmacSecret: config.checkinHmacSecret,
    challengeTtlSeconds: config.checkinChallengeTtlSeconds,
  });
  const merchantService = new MerchantService({
    appDb,
    receiverPayments,
    payerPayments,
    receiverNodeName: config.fiberReceiverNode,
    defaultExpirySeconds: config.orderExpirySeconds,
  });
  const healthService = new HealthService({
    config,
    appDb,
    ckbVerifier,
    fiberClients,
  });

  // Startup reconciliation (safe if Fiber or CKB is temporarily offline)
  const released = eventService.releaseExpiredReservations();
  const reconciledOrders = await ticketOrderService.reconcilePendingOrders();
  const reconciledJobs = await issuanceService.reconcileSubmittedJobs();

  const app = createApp({
    appDb,
    healthService,
    eventService,
    ticketOrderService,
    issuanceService,
    checkinService,
    merchantService,
  });

  const server = app.listen(config.backendPort, config.backendHost, () => {
    console.log(`Fiber Event Pass Backend running at http://${config.backendHost}:${config.backendPort}`);
    console.log(`  Database    : ${config.databasePath} (migrations: ${migrations.join(", ")})`);
    console.log(`  CKB Network : CKB Testnet (${config.ckbRpcUrl})`);
    console.log(`  Fiber Roles : payer=${config.fiberPayerNode} -> receiver=${config.fiberReceiverNode}`);
    console.log(
      `  Reconciled  : releasedExpired=${released}, pendingOrdersChecked=${reconciledOrders.length}, issuanceVerified=${reconciledJobs}`
    );
  });

  const shutdown = () => {
    server.close(() => {
      appDb.close();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Backend failed to start:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
