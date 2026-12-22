# CKBuilder — Week 6 Learning Report

- **Programme:** Community Keeps Building — Builder Track
- **Date:** 22 December 2026
- **Environment:** Windows 11, PowerShell, Node.js `v24.14.1`, pnpm `11.5.1`, Fiber `fnn v0.10.1 (d9b6bbd)`, `ckb-cli 1.12.0`, Express `5`, React `19`, Vite `8`, `node:sqlite`, `node:test`, CKB Testnet
- **Working directory:** `week-06/`

---

## 1. Overview

In Week 3, I ran two Fiber nodes and tested a direct payment channel. In Week 6, I extended that setup into a three-node topology and a small checkout service that can be reused for my Fiber Event Pass project in Week 7.

I used AI assistance to help draft the TypeScript scripts, services, tests, and checkout interface inside a single `pnpm` workspace under [`week-06/`](./), reusing the `fnn v0.10.1` binary from Week 3. I then manually started and configured the Fiber nodes, worked through the live channel and RPC errors, ran every script and test suite on my machine, and verified the Testnet checkout flow and screenshots myself.

---

## 2. Exercise 01 — Fiber Network Topology & Multi-hop Routing

I ran three local Fiber nodes on CKB Testnet using PowerShell scripts in [`01_fiber_topology/scripts/`](./01_fiber_topology/scripts/):

- **Alice:** RPC `8227`, P2P `8228`
- **Bob:** RPC `8237`, P2P `8238` (forwarding fee rate `1000 / 1,000,000`, or `0.1%`)
- **Charlie:** RPC `8247`, P2P `8248`

I connected `Alice -> Bob` and `Bob -> Charlie` with no direct channel between Alice and Charlie, so payments from Alice to Charlie had to route through Bob.

Running `pnpm run ex01:multihop` ([`multihop_demo.ts`](./01_fiber_topology/ts/multihop_demo.ts)) verified a live `10 CKB` Testnet multi-hop payment:

- **Route:** `Alice -> Bob -> Charlie` (`Direct A<->C channel: NONE`, `Graph channels visible: 2`)
- **Amount:** `10 CKB` (Testnet)
- **Payment hash:** `0x0864bd23316eb046c268ea3e77d8e5079759d149e049ee1812f61c9640ac985e` (`0x0864bd23316eb046...` in terminal output)
- **Payment status:** `Created -> Success`
- **Invoice status:** `Paid`
- **Routing fee:** `1,000,000` shannons (`0.01 CKB`)

| Channel | Before (`local / remote` CKB) | After (`local / remote` CKB) |
| --- | --- | --- |
| `Alice–Bob` | `379.98 / 20.02` | `369.97 / 30.03` |
| `Bob–Charlie` | `380 / 20` | `370 / 30` |

### Troubleshooting

Getting the three-node channels ready required fixing four concrete issues shown in the Fiber `0.10.1` logs and RPC output:

1. **Auto-accept funding minimum:** The initial config used `auto_accept_channel_ckb_funding_amount = 9900000000` (`99 CKB`). Fiber `0.10.1` rejected it because this configuration required at least `10000000000` (`100 CKB`). Raising it to `100 CKB` fixed channel acceptance.
2. **RPC field names:** Fiber `0.10.1` uses `pubkey` in `open_channel` and `list_channels`, not `peer_id` or `node_id`. Before updating the scripts, `open_channel` failed with `Invalid params`, and comparing `undefined === undefined` falsely reported a direct Alice–Charlie channel.
3. **Stale processes and store locks:** Restarting nodes while old `fnn` processes were still running caused RocksDB `LOCK` file errors and left unfunded temporary channels (`No channel with temp id ... found`). Stopping the stale processes, restarting cleanly, and abandoning the stale temporary channels resolved this.
4. **Channel funding capacity error on Bob:** When opening both channels at once, Bob's log reported `Failed to fund channel (attempt 1/5): Failed to build CKB tx: balance capacity error: capacity not enough: need more capacity, value=100.0`. Re-running `pnpm run ex01:setup` after the first channel confirmed opened the second channel cleanly.

- **Folder:** [01_fiber_topology](./01_fiber_topology/)
- **Screenshots (2):** [01_topology_ready.png](./01_fiber_topology/screenshots/01_topology_ready.png) (node status check) · [02_multihop_payment.png](./01_fiber_topology/screenshots/02_multihop_payment.png) (verified multi-hop payment)

---

## 3. Exercise 02 — Payment Service & Reliability

I implemented `FiberPaymentService` in [`02_payment_service/src/paymentService.ts`](./02_payment_service/src/paymentService.ts) on top of the Fiber JSON-RPC methods (`new_invoice`, `get_invoice`, `parse_invoice`, `send_payment`, `get_payment`). Because Fiber `0.10.1` places `payment_hash`, `timestamp`, and `attrs` inside `invoice.data`, [`shared/fiberTypes.ts`](./shared/fiberTypes.ts) reads those fields from `invoice.data`.

The service handles four reliability requirements:

- Validates and checks invoice expiry before calling `send_payment`.
- Deduplicates repeated application requests using an `idempotencyKey`.
- Returns `Uncertain` on RPC timeout instead of automatically resending a payment.
- Reconciles `Uncertain` payments by querying `get_payment`.

All **8/8** automated tests in [`paymentService.test.ts`](./02_payment_service/tests/paymentService.test.ts) (`pnpm run ex02:test`) ran against **mocked Fiber RPC responses** (not live Testnet transactions) so failure states could be tested reproducibly:

1. Successful payment (`Created -> Success`) — PASS
2. Invalid invoice rejected before calling `send_payment` — PASS
3. Expired invoice rejected before calling `send_payment` — PASS
4. Insufficient liquidity returns `Failed` status with error reason — PASS
5. Duplicate payment request uses idempotency key and calls `send_payment` once — PASS
6. RPC connection failure surfaces typed `FiberRpcError` — PASS
7. Payment RPC timeout returns `Uncertain` without blindly resending — PASS
8. Recovery and status reconciliation resolves `Uncertain` payment via `get_payment` — PASS

- **Folder:** [02_payment_service](./02_payment_service/)
- **Screenshot (1):** [01_payment_service_tests.png](./02_payment_service/screenshots/01_payment_service_tests.png)

---

## 4. Exercise 03 — Channel Liquidity & Routing Fees

Using the live Testnet three-node topology, I ran [`liquidity_inspect.ts`](./03_channel_liquidity/ts/liquidity_inspect.ts) and [`liquidity_experiment.ts`](./03_channel_liquidity/ts/liquidity_experiment.ts) using `bigint` shannons (`1 CKB = 100,000,000` shannons) to avoid floating-point rounding issues.

| Step | Action | `Alice–Bob` (`local / remote` CKB) | `Bob–Charlie` (`local / remote` CKB) | Routing Fee |
| --- | --- | --- | --- | --- |
| 1 | Initial (`ex03:inspect`) | `369.97 / 30.03` | `370 / 30` | — |
| 2 | Forward `10 CKB` (`A -> B -> C`) | `359.96 / 40.04` | `360 / 40` | `0.01 CKB` (`1,000,000` shannons) |
| 3 | Reverse `3 CKB` (`C -> B -> A`) | `362.96 / 37.04` | `363.003 / 36.997` | `0.003 CKB` (`300,000` shannons) |
| 4 | Oversized `10,000 CKB` (`A -> B -> C`) | `362.96 / 37.04` | `363.003 / 36.997` | Rejected (unchanged) |

Step 4 failed with `Insufficient balance: max outbound liquidity 36296000000 is insufficient, required amount: 1000000000000`, and both channels kept the exact same balances afterward.

Note on capacity fields: `list_channels` reports each channel's spendable `local_balance` (outbound) and `remote_balance` (inbound), summing to `400 CKB` spendable in each channel here. Total on-chain funding capacity and protocol reserve were not independently verified against the Layer 1 funding cells in this script, so only the observed spendable balances and off-chain routing fees are reported above. Regular Fiber payments take place off-chain, while channel funding and settlement transactions require on-chain fees.

- **Folder:** [03_channel_liquidity](./03_channel_liquidity/)
- **Screenshots (2):** [01_liquidity_inspection.png](./03_channel_liquidity/screenshots/01_liquidity_inspection.png) · [02_liquidity_experiment.png](./03_channel_liquidity/screenshots/02_liquidity_experiment.png)

---

## 5. Exercise 04 — Order & Payment Integration

In [`04_order_payment/`](./04_order_payment/), I connected order records in SQLite (`node:sqlite`, [`orderStore.ts`](./04_order_payment/src/orderStore.ts)) to `OrderPaymentService` ([`orderPaymentService.ts`](./04_order_payment/src/orderPaymentService.ts)).

Each order stores its `orderId`, `paymentHash`, and expected amount in shannons. Before fulfilling an order, the backend queries the merchant node's `get_invoice` RPC to confirm settlement, checks that the `payment_hash` and amount match, and marks fulfilment using an atomic SQL update (`UPDATE orders SET fulfilled = 1 ... WHERE fulfilled = 0`).

Running `pnpm run ex04:test` ([`orderPayment.test.ts`](./04_order_payment/tests/orderPayment.test.ts)) passed **6/6** integration tests using **real SQLite persistence** and **mocked Fiber RPC**:

1. Successful order creation, verified settlement, and fulfilment — PASS
2. Unpaid order remains pending and cannot be fulfilled — PASS
3. Expired invoice transitions order to expired and blocks fulfilment — PASS
4. Incorrect payment association (mismatched `payment_hash` or amount) is rejected — PASS
5. Duplicate fulfilment is blocked atomically — PASS
6. Reconciliation after application restart recovers pending SQLite orders — PASS

- **Folder:** [04_order_payment](./04_order_payment/)
- **Screenshot (1):** [01_order_integration_tests.png](./04_order_payment/screenshots/01_order_integration_tests.png)

---

## 6. Exercise 05 — Fiber Checkout Playground

In [`05_fiber_checkout/`](./05_fiber_checkout/), I connected `FiberPaymentService` and `OrderPaymentService` to an Express backend (`127.0.0.1:4006`, [`server.ts`](./05_fiber_checkout/backend/server.ts)) and a simple React/Vite frontend (`localhost:5176`, [`App.tsx`](./05_fiber_checkout/frontend/src/App.tsx)). Charlie acts as the merchant node and Alice acts as the test payer node on CKB Testnet.

Verified live Testnet checkout run:

- **Order ID:** `ORD-1DCE2FD7`
- **Product:** `Event Pass Ticket`
- **Amount:** `10 CKB` (Testnet)
- **Payment hash:** `0x8b4df5a88f1fe0eeb056a020a6a6a3f1f6a94728352295a2df9686eb9babb4b3`
- **Final status:** `Payment Status: paid` (`Expires in: Settled`), `Fulfilled: Yes`

While testing the TypeScript CLI scripts on Windows, I also replaced `process.exit(1)` with `process.exitCode = 1` to avoid a Node 24 `UV_HANDLE_CLOSING` assertion on exit. Duplicate fulfilment protection was verified in the automated Exercise 04 test suite rather than repeated manually in the checkout UI.

- **Folder:** [05_fiber_checkout](./05_fiber_checkout/)
- **Screenshots (3):**
  [01_checkout_interface.png](./05_fiber_checkout/screenshots/01_checkout_interface.png) (checkout interface and online Fiber nodes) ·
  [02_invoice_qr.png](./05_fiber_checkout/screenshots/02_invoice_qr.png) (created order, pending payment, invoice and QR code) ·
  [03_fulfillment_verification.png](./05_fiber_checkout/screenshots/03_fulfillment_verification.png) (final paid and fulfilled order)

---

## 7. Reflection & Plan for Week 7

Four practical takeaways stood out from running the nodes and tests this week:

1. **Direct vs. multi-hop payments:** In my Week 3 direct payment test, the routing fee was zero because there was no intermediate forwarding node. In a multi-hop topology (`Alice -> Bob -> Charlie`), the intermediate node forwards the payment and deducts its forwarding fee (`0.1%` here), so Alice pays `10.01 CKB` for Charlie to receive `10 CKB`.
2. **Directional liquidity:** A channel's total spendable balance does not guarantee a payment can pass in either direction. Each hop along the route must have enough outbound liquidity (`local_balance`) in the payment direction, otherwise route building fails while channel balances stay unchanged.
3. **Server-side verification before fulfilment:** The backend cannot rely on client-side status updates. Checking the merchant Fiber node's invoice status, verifying the `payment_hash` and amount, and guarding fulfilment with an atomic database update prevents fulfilling unpaid, mismatched, or duplicate orders.
4. **Reuse in Week 7 (Fiber Event Pass):** The checkout flow from Exercise 05 (`FiberPaymentService`, `OrderStore`, and `OrderPaymentService`) can serve as the payment step for Fiber Event Pass. Once an order's invoice is verified as `paid`, Week 7 can trigger minting the Week 5 Spore + `ticket-state` ticket instead of only toggling a local `fulfilled` flag.

If you have any feedback on coordinating off-chain Fiber settlement with on-chain CKB ticket minting in Week 7, I would appreciate your advice.

Thank you for your time and guidance.
