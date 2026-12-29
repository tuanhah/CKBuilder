import {
  DEPLOYED_TICKET_STATE_CONTRACT,
  type CkbTicketVerifier,
} from "../../../../packages/ckb/src/index.js";
import { FiberRpcClient, type FiberNodeName } from "../../../../packages/fiber/src/index.js";
import {
  fromHexQuantity,
  shannonsToCkb,
  type SystemHealthResponse,
} from "../../../../packages/shared/src/index.js";
import type { AppConfig } from "../config.js";
import type { AppDatabase } from "../db.js";

export class HealthService {
  private readonly config: AppConfig;
  private readonly appDb: AppDatabase;
  private readonly ckbVerifier: CkbTicketVerifier;
  private readonly fiberClients: Record<FiberNodeName, FiberRpcClient>;

  constructor(params: {
    config: AppConfig;
    appDb: AppDatabase;
    ckbVerifier: CkbTicketVerifier;
    fiberClients: Record<FiberNodeName, FiberRpcClient>;
  }) {
    this.config = params.config;
    this.appDb = params.appDb;
    this.ckbVerifier = params.ckbVerifier;
    this.fiberClients = params.fiberClients;
  }

  async getHealth(): Promise<SystemHealthResponse> {
    let dbOk = false;
    let migrations: string[] = [];
    try {
      migrations = this.appDb.listAppliedMigrations();
      dbOk = true;
    } catch {
      dbOk = false;
    }

    let ckbOk = false;
    let tipBlockNumber: string | null = null;
    let ckbError: string | undefined;
    try {
      tipBlockNumber = await this.ckbVerifier.getTipBlockNumber();
      ckbOk = true;
    } catch (err) {
      ckbError = err instanceof Error ? err.message : String(err);
    }

    const nodeNames: FiberNodeName[] = ["alice", "bob", "charlie"];
    const nodeStatuses = await Promise.all(
      nodeNames.map(async (name) => {
        try {
          const client = this.fiberClients[name];
          const [info, peers, channels] = await Promise.all([
            client.nodeInfo(),
            client.listPeers(),
            client.listChannels(false),
          ]);
          const readyChannels = channels.channels.filter(
            (c) => c.state.state_name === "ChannelReady" || c.state.state_name === "CHANNEL_READY"
          );
          const outbound = readyChannels.reduce(
            (sum, c) => sum + fromHexQuantity(c.local_balance),
            0n
          );
          return {
            name,
            online: true,
            version: info.version,
            pubkey: info.pubkey,
            peersCount: peers.peers.length,
            channelsCount: channels.channels.length,
            readyChannelsCount: readyChannels.length,
            outboundLiquidityShannons: outbound.toString(),
            outboundLiquidityCkb: shannonsToCkb(outbound),
          };
        } catch (err) {
          return {
            name,
            online: false,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      })
    );

    const aliceStatus = nodeStatuses.find((n) => n.name === "alice");
    const bobStatus = nodeStatuses.find((n) => n.name === "bob");
    const charlieStatus = nodeStatuses.find((n) => n.name === "charlie");

    const multiHopReady = Boolean(
      aliceStatus?.online &&
        bobStatus?.online &&
        charlieStatus?.online &&
        (aliceStatus.readyChannelsCount ?? 0) >= 1 &&
        (bobStatus.readyChannelsCount ?? 0) >= 2 &&
        (charlieStatus.readyChannelsCount ?? 0) >= 1
    );

    const fiberOk = Boolean(
      nodeStatuses.find((n) => n.name === this.config.fiberReceiverNode)?.online
    );

    return {
      ok: dbOk && ckbOk && fiberOk,
      timestamp: new Date().toISOString(),
      backend: {
        ok: true,
        host: this.config.backendHost,
        port: this.config.backendPort,
      },
      database: {
        ok: dbOk,
        path: this.config.databasePath === ":memory:" ? ":memory:" : ".data/fiber_event_pass.db",
        migrationsApplied: migrations,
      },
      ckb: {
        ok: ckbOk,
        network: "CKB Testnet (Pudge)",
        rpcUrl: this.config.ckbRpcUrl,
        tipBlockNumber,
        ticketStateContractCodeHash: DEPLOYED_TICKET_STATE_CONTRACT.codeHash,
        error: ckbError,
      },
      fiber: {
        ok: fiberOk,
        payerNode: this.config.fiberPayerNode,
        receiverNode: this.config.fiberReceiverNode,
        nodes: nodeStatuses,
        multiHopReady,
      },
    };
  }
}
