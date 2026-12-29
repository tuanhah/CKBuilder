import { FiberRpcError, type FiberRpcTransport, type InvoiceStatus } from "../../packages/fiber/src/index.js";
import { toHexQuantity } from "../../packages/shared/src/index.js";
import type { CkbTicketVerifier, OnchainTicketVerification } from "../../packages/ckb/src/index.js";

export interface MockInvoiceEntry {
  invoiceAddress: string;
  paymentHash: string;
  amountHex: string;
  currency: "Fibb" | "Fibt" | "Fibd";
  createdSec: number;
  expirySec: number;
  status: InvoiceStatus;
}

export class MockFiberPairTransport {
  readonly invoices = new Map<string, MockInvoiceEntry>();
  readonly invoiceByAddress = new Map<string, MockInvoiceEntry>();
  readonly paymentStatuses = new Map<string, { status: "Created" | "Inflight" | "Success" | "Failed"; fee: string; error?: string }>();
  sendPaymentCalls = 0;
  simulateTimeoutOnSend = false;
  simulateInsufficientLiquidity = false;
  private counter = 1;
  private readonly nowSecFn: () => number;

  constructor(nowSecFn: () => number) {
    this.nowSecFn = nowSecFn;
  }

  receiverTransport(): FiberRpcTransport {
    return {
      call: async <T = unknown>(method: string, params: unknown[] = []): Promise<T> => {
        if (method === "node_info") {
          return { version: "0.10.1-mock", pubkey: "03" + "cc".repeat(32), addresses: [], chain_hash: "0x00" } as T;
        }
        if (method === "list_peers") return { peers: [{ pubkey: "03" + "bb".repeat(32), address: "/ip4/127.0.0.1/tcp/8238" }] } as T;
        if (method === "list_channels") {
          return {
            channels: [
              {
                channel_id: "0x" + "11".repeat(32),
                is_public: true,
                pubkey: "03" + "bb".repeat(32),
                state: { state_name: "ChannelReady" },
                local_balance: toHexQuantity(30_00000000n),
                offered_tlc_balance: "0x0",
                remote_balance: toHexQuantity(370_00000000n),
                received_tlc_balance: "0x0",
              },
            ],
          } as T;
        }
        if (method === "new_invoice") {
          const p = params[0] as { amount: string; currency?: "Fibb" | "Fibt" | "Fibd"; expiry?: string };
          const id = this.counter++;
          const paymentHash = `0x${id.toString(16).padStart(64, "0")}`;
          const invoiceAddress = `fibt10000000001pp5w07mock${id}`;
          const expirySec = p.expiry ? Number(BigInt(p.expiry)) : 600;
          const entry: MockInvoiceEntry = {
            invoiceAddress,
            paymentHash,
            amountHex: p.amount,
            currency: p.currency ?? "Fibt",
            createdSec: this.nowSecFn(),
            expirySec,
            status: "Open",
          };
          this.invoices.set(paymentHash, entry);
          this.invoiceByAddress.set(invoiceAddress, entry);
          return {
            invoice_address: invoiceAddress,
            invoice: {
              currency: entry.currency,
              amount: entry.amountHex,
              data: {
                payment_hash: paymentHash,
                timestamp: toHexQuantity(entry.createdSec),
                attrs: [{ expiry_time: toHexQuantity(entry.expirySec) }],
              },
            },
          } as T;
        }
        if (method === "get_invoice") {
          const { payment_hash } = params[0] as { payment_hash: string };
          const entry = this.invoices.get(payment_hash);
          if (!entry) throw new Error(`Invoice not found: ${payment_hash}`);
          return {
            invoice_address: entry.invoiceAddress,
            status: entry.status,
            invoice: {
              currency: entry.currency,
              amount: entry.amountHex,
              data: {
                payment_hash: entry.paymentHash,
                timestamp: toHexQuantity(entry.createdSec),
                attrs: [{ expiry_time: toHexQuantity(entry.expirySec) }],
              },
            },
          } as T;
        }
        throw new Error(`Unexpected receiver RPC method: ${method}`);
      },
    };
  }

  payerTransport(): FiberRpcTransport {
    return {
      call: async <T = unknown>(method: string, params: unknown[] = []): Promise<T> => {
        if (method === "node_info") {
          return { version: "0.10.1-mock", pubkey: "02" + "aa".repeat(32), addresses: [], chain_hash: "0x00" } as T;
        }
        if (method === "list_peers") return { peers: [{ pubkey: "03" + "bb".repeat(32), address: "/ip4/127.0.0.1/tcp/8238" }] } as T;
        if (method === "list_channels") {
          return {
            channels: [
              {
                channel_id: "0x" + "22".repeat(32),
                is_public: true,
                pubkey: "03" + "bb".repeat(32),
                state: { state_name: "ChannelReady" },
                local_balance: toHexQuantity(350_00000000n),
                offered_tlc_balance: "0x0",
                remote_balance: toHexQuantity(50_00000000n),
                received_tlc_balance: "0x0",
              },
            ],
          } as T;
        }
        if (method === "parse_invoice") {
          const { invoice } = params[0] as { invoice: string };
          const entry = this.invoiceByAddress.get(invoice);
          if (!entry) throw new FiberRpcError({ message: "Invalid invoice", code: -32602, method });
          return {
            invoice: {
              currency: entry.currency,
              amount: entry.amountHex,
              data: {
                payment_hash: entry.paymentHash,
                timestamp: toHexQuantity(entry.createdSec),
                attrs: [{ expiry_time: toHexQuantity(entry.expirySec) }],
              },
            },
          } as T;
        }
        if (method === "send_payment") {
          this.sendPaymentCalls++;
          const { invoice } = params[0] as { invoice: string };
          const entry = this.invoiceByAddress.get(invoice);
          if (!entry) throw new Error("Unknown invoice");
          if (this.simulateTimeoutOnSend) {
            this.paymentStatuses.set(entry.paymentHash, { status: "Success", fee: toHexQuantity(1_000_000n) });
            entry.status = "Paid";
            throw new FiberRpcError({
              message: "Fiber RPC timeout after 5000ms calling send_payment",
              code: "TIMEOUT",
              method,
              isTimeout: true,
            });
          }
          if (this.simulateInsufficientLiquidity) {
            this.paymentStatuses.set(entry.paymentHash, {
              status: "Failed",
              fee: "0x0",
              error: "Insufficient outbound liquidity",
            });
            return {
              payment_hash: entry.paymentHash,
              status: "Failed",
              created_at: "0x0",
              last_updated_at: "0x0",
              failed_error: "Insufficient outbound liquidity",
              fee: "0x0",
            } as T;
          }
          entry.status = "Paid";
          this.paymentStatuses.set(entry.paymentHash, { status: "Success", fee: toHexQuantity(1_000_000n) });
          return {
            payment_hash: entry.paymentHash,
            status: "Success",
            created_at: "0x0",
            last_updated_at: "0x0",
            fee: toHexQuantity(1_000_000n),
          } as T;
        }
        if (method === "get_payment") {
          const { payment_hash } = params[0] as { payment_hash: string };
          const st = this.paymentStatuses.get(payment_hash);
          if (!st) throw new Error(`Payment not found: ${payment_hash}`);
          return {
            payment_hash,
            status: st.status,
            created_at: "0x0",
            last_updated_at: "0x0",
            failed_error: st.error ?? null,
            fee: st.fee,
          } as T;
        }
        throw new Error(`Unexpected payer RPC method: ${method}`);
      },
    };
  }
}

export class MockCkbVerifier implements CkbTicketVerifier {
  tip = "23450000";
  txState = new Map<string, OnchainTicketVerification>();
  signatureVerifier?: (params: {
    message: string;
    expectedOwnerWallet: string;
    signature: { signature: string; identity: string; signType: string };
  }) => Promise<boolean>;

  async getTipBlockNumber(): Promise<string> {
    return this.tip;
  }

  async verifyTicketIssuance(params: {
    txHash: string;
    sporeId: string;
    stateTypeId?: string | null;
    expectedOwnerWallet: string;
  }): Promise<OnchainTicketVerification> {
    const preset = this.txState.get(params.txHash);
    if (preset) return preset;
    return {
      txCommitted: true,
      txStatus: "committed",
      sporeLive: true,
      ownerAddress: params.expectedOwnerWallet,
      ownerMatchesExpected: true,
      sporeContentText: JSON.stringify({ app: "Fiber Event Pass" }),
      sporeOutPoint: { txHash: params.txHash, index: "0x0" },
      stateCellLive: true,
      stateStatus: "Valid",
      stateOutPoint: { txHash: params.txHash, index: "0x1" },
      organizerLockHash: "0x" + "aa".repeat(32),
      onchainEventId: "1",
    };
  }

  async verifyHolderSignature(params: {
    message: string;
    expectedOwnerWallet: string;
    signature: { signature: string; identity: string; signType: string };
  }): Promise<boolean> {
    if (this.signatureVerifier) {
      return this.signatureVerifier(params);
    }
    return false;
  }
}
