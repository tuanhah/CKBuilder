import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { FiberNodeName } from "../../../packages/fiber/src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const WEEK07_ROOT = path.resolve(__dirname, "..", "..", "..");

export interface AppConfig {
  backendHost: string;
  backendPort: number;
  frontendPort: number;
  databasePath: string;
  ckbNetwork: "testnet";
  ckbRpcUrl: string;
  fiberRpcUrls: Record<FiberNodeName, string>;
  fiberPayerNode: FiberNodeName;
  fiberReceiverNode: FiberNodeName;
  checkinHmacSecret: string;
  orderExpirySeconds: number;
  checkinChallengeTtlSeconds: number;
}

function assertLocalhostUrl(name: string, urlStr: string): string {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error(`Invalid URL for ${name}: ${urlStr}`);
  }
  if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
    throw new Error(`Security policy: ${name} must bind to localhost only (got ${parsed.hostname})`);
  }
  return urlStr;
}

function parseNodeName(name: string, value: string): FiberNodeName {
  if (value === "alice" || value === "bob" || value === "charlie") {
    return value;
  }
  throw new Error(`Invalid Fiber node name for ${name}: ${value}`);
}

export function loadConfig(): AppConfig {
  const ckbNetwork = (process.env.CKB_NETWORK || "testnet").toLowerCase();
  if (ckbNetwork !== "testnet") {
    throw new Error(`Safety policy: Week 07 MVP supports CKB Testnet only (got ${ckbNetwork}).`);
  }

  const backendHost = process.env.BACKEND_HOST || "127.0.0.1";
  if (!["127.0.0.1", "localhost"].includes(backendHost)) {
    throw new Error(`Security policy: BACKEND_HOST must be localhost (got ${backendHost}).`);
  }

  const backendPort = Number(process.env.BACKEND_PORT || 3007);
  const frontendPort = Number(process.env.FRONTEND_PORT || 5177);
  if (!Number.isInteger(backendPort) || backendPort <= 0 || backendPort > 65535) {
    throw new Error(`Invalid BACKEND_PORT: ${process.env.BACKEND_PORT}`);
  }

  const dbRel = process.env.DATABASE_PATH || ".data/fiber_event_pass.db";
  const databasePath =
    dbRel === ":memory:" ? ":memory:" : path.resolve(WEEK07_ROOT, dbRel);

  return {
    backendHost,
    backendPort,
    frontendPort,
    databasePath,
    ckbNetwork: "testnet",
    ckbRpcUrl: process.env.CKB_RPC_URL || "https://testnet.ckbapp.dev/",
    fiberRpcUrls: {
      alice: assertLocalhostUrl("FIBER_ALICE_RPC", process.env.FIBER_ALICE_RPC || "http://127.0.0.1:8227"),
      bob: assertLocalhostUrl("FIBER_BOB_RPC", process.env.FIBER_BOB_RPC || "http://127.0.0.1:8237"),
      charlie: assertLocalhostUrl("FIBER_CHARLIE_RPC", process.env.FIBER_CHARLIE_RPC || "http://127.0.0.1:8247"),
    },
    fiberPayerNode: parseNodeName("FIBER_PAYER_NODE", process.env.FIBER_PAYER_NODE || "alice"),
    fiberReceiverNode: parseNodeName("FIBER_RECEIVER_NODE", process.env.FIBER_RECEIVER_NODE || "charlie"),
    checkinHmacSecret:
      process.env.CHECKIN_HMAC_SECRET || "local-dev-checkin-secret-change-me",
    orderExpirySeconds: Math.max(60, Number(process.env.ORDER_EXPIRY_SECONDS || 600)),
    checkinChallengeTtlSeconds: Math.max(
      30,
      Number(process.env.CHECKIN_CHALLENGE_TTL_SECONDS || 120)
    ),
  };
}
