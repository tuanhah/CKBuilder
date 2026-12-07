# CKBuilder — Week 3 Learning Report

* **Programme:** Community Keeps Building — Builder Track
* **Date:** 28 November 2026
* **Environment:** Windows, Antigravity, PowerShell, CKB Testnet
* **Working directory:** `D:\CKBuilder\week-03`

---

## 1. Introduction

After working with on-chain CKB transactions and the CCC SDK in Weeks 1 and 2, I spent this week learning Fiber Network. My goal was to see how off-chain payment channels work end-to-end — from setting up two local nodes and opening a channel, to sending payments, testing edge cases, and settling the channel back on CKB Testnet. At the end, I built a small web dashboard to run these Fiber RPC calls from a browser.

I split the work into six exercises under `week-03/` so each step could be tested and verified on its own.

---

## 2. Development Environment

All exercises ran locally on Windows using PowerShell, while funding and settlement transactions were broadcast to CKB Testnet. All CKB amounts below are testnet funds.

| Tool | Version / Address |
| :--- | :--- |
| **Git** | `2.53.0.windows.2` |
| **Node.js** | `v24.14.1` |
| **pnpm** | `11.5.1` |
| **Cargo / Rust** | `1.100.0` |
| **ckb-cli** | `1.12.0` |
| **Fiber (`fnn`)** | `0.10.1 (d9b6bbd)` |
| **CKB Testnet RPC** | `https://testnet.ckbapp.dev/` |
| **Alice / Bob RPC** | `127.0.0.1:8227` / `127.0.0.1:8237` |
| **Playground stack** | React, TypeScript, Vite, Express |

---

## 3. Exercise 01 — Fiber Network Setup

* **Folder:** [`01_fiber_setup/`](./01_fiber_setup/) · **Notes:** [`README.md`](./01_fiber_setup/README.md)

I set up two local Fiber nodes (Alice and Bob) on Windows and connected both to CKB Testnet. Each node used its own data directory, RPC port, and P2P port so they could run side by side on the same machine.

| Node | RPC Port | P2P Port | Initial Wallet Balance |
| :--- | :---: | :---: | :---: |
| **Alice** | `8227` | `8228` | 10,000 CKB |
| **Bob** | `8237` | `8238` | 10,000 CKB |

Both nodes returned their public keys via `node_info` and reported Fiber `0.10.1`. I verified the listening ports and funded both testnet wallets before moving on to channels.

Getting both nodes running on Windows took a bit of troubleshooting: I ran into a port conflict and an account password prompt issue. Later, when restarting Bob, PowerShell required `./fnn.exe` (or `.\fnn.exe`) instead of `fnn`, and the encrypted key needed `FIBER_SECRET_KEY_PASSWORD`. Using the startup script handled the password without regenerating the node identity.

This setup made the distinction between a CKB wallet, a Fiber node identity, and the node's RPC endpoint much clearer.

**Evidence:**
* [Environment check](./01_fiber_setup/screenshots/01_environment_check.png) · [Node A account](./01_fiber_setup/screenshots/02_node_a_account.png) · [Node A started](./01_fiber_setup/screenshots/03_node_a_started.png) · [Node A RPC](./01_fiber_setup/screenshots/04_node_a_rpc.png)
* [Node B account](./01_fiber_setup/screenshots/05_node_b_account.png) · [Node B config](./01_fiber_setup/screenshots/06_node_b_config.png) · [Port check](./01_fiber_setup/screenshots/07_nodes_port_check.png) · [Both nodes RPC](./01_fiber_setup/screenshots/08_both_nodes_rpc.png) · [Testnet balance](./01_fiber_setup/screenshots/09_testnet_balance.png)

---

## 4. Exercise 02 — Channel Management

* **Folder:** [`02_channel_management/`](./02_channel_management/)

I connected Alice to Bob over the local P2P address `/ip4/127.0.0.1/tcp/8238`, verified they appeared in each other's peer list, and opened a public channel funded with `500 CKB` from Alice.

* **Channel ID:** `0xdc661fef4b1f5588758a0785330a7fbd6c4dbc0df7550d7643b574f49278fcee`
* **Funding transaction:** `0xd3f7dd09405657985ff6da319b24f3f7ab9227ccd6cfa49c63f8ef132a2c77dd`

| Check | Result |
| :--- | :--- |
| **Funding transaction** | Committed |
| **Channel state (both nodes)** | `ChannelReady` |
| **Alice spendable balance** | 400 CKB |
| **Bob spendable balance** | 0 CKB |

I watched the channel move through its intermediate states until both nodes reached `ChannelReady`. One useful thing I noticed is that the funding amount (`500 CKB`) is higher than the spendable balance (`400 CKB`) because part of the capacity is reserved for channel operation and settlement.

**Evidence:**
* [Nodes status](./02_channel_management/01_nodes_status.png) · [Peer connection](./02_channel_management/02_peer_connection.png) · [Peer list](./02_channel_management/03_peer_list.png) · [Open channel](./02_channel_management/04_open_channel.png)
* [Funding transaction](./02_channel_management/05_funding_transaction.png) · [Channel ready](./02_channel_management/06_channel_ready.png) · [Channel balance](./02_channel_management/07_channel_balance.png)

---

## 5. Exercise 03 — Invoice and Payment

* **Folder:** [`03_invoice_payment/`](./03_invoice_payment/)

Bob generated a Testnet invoice for `5 CKB` with a 1-hour expiry. Alice paid it using `send_payment`, and I queried both the payment status and the invoice status afterwards.

* **Payment hash:** `0xe760762867bff3c7193db0d7ad2e19c56ff0af48fb5567f1637564baddc0852a`

| Check | Result |
| :--- | :--- |
| **Initial payment state** | `Created` |
| **Final payment state** | `Success` |
| **Invoice state** | `Paid` |
| **Routing fee** | 0 CKB |
| **Alice balance** | 400 → 395 CKB |
| **Bob balance** | 0 → 5 CKB |

My first `get_invoice` call failed with an invalid-parameters error because I passed a raw string instead of an object containing `payment_hash`. Once I fixed the request payload, I could confirm the invoice had moved to `Paid`. It was also a good reminder not to treat the initial `Created` response from `send_payment` as a completed payment.

**Evidence:**
* [Balance before](./03_invoice_payment/01_balance_before.png) · [Create invoice](./03_invoice_payment/02_create_invoice.png) · [Invoice details](./03_invoice_payment/03_invoice_details.png) · [Send payment](./03_invoice_payment/04_send_payment.png)
* [Payment status](./03_invoice_payment/05_payment_status.png) · [Invoice paid](./03_invoice_payment/06_invoice_paid.png) · [Balance after](./03_invoice_payment/07_balance_after.png)

---

## 6. Exercise 04 — Payment Testing

* **Folder:** [`04_payment_testing/`](./04_payment_testing/)

Using the same channel (starting at `395 CKB` for Alice and `5 CKB` for Bob), I ran seven test cases covering normal payments, reverse payments, and expected failures.

| Test Case | Observed Result |
| :--- | :--- |L
| **TC01 — Initial balance** | Alice 395 CKB, Bob 5 CKB |
| **TC02 — Alice sends 10 CKB** | `Success`; fee 0 CKB |
| **TC03 — Bob sends 3 CKB** | `Success`; fee 0 CKB |
| **TC04 — Alice attempts 1,000 CKB** | Rejected: insufficient outbound liquidity |
| **TC05 — Reuse paid invoice** | Rejected: existing successful payment session |
| **TC06 — Expired 2 CKB invoice** | Rejected after expiry |
| **TC07 — Final balance** | Alice 388 CKB, Bob 12 CKB (total 400 CKB) |

All seven cases behaved as expected. Both nodes stayed in `ChannelReady`, and none of the rejected payments affected the channel balances.

The reverse payment (TC03) made liquidity flow concrete: receiving funds from Alice gave Bob outbound liquidity that he could immediately send back. These tests only cover a direct two-node channel, not multi-hop routing.

**Evidence:**
* [Initial balance](./04_payment_testing/01_initial_balance.png) · [Forward payment](./04_payment_testing/02_forward_payment.png) · [Reverse payment](./04_payment_testing/03_reverse_payment.png) · [Insufficient balance](./04_payment_testing/04_insufficient_balance.png)
* [Duplicate payment](./04_payment_testing/05_duplicate_payment.png) · [Expired invoice](./04_payment_testing/06_expired_invoice.png) · [Final balance](./04_payment_testing/07_final_balance.png)

---

## 7. Exercise 05 — Channel Closing

* **Folder:** [`05_channel_closing/`](./05_channel_closing/)

Next, I closed the original channel cooperatively from Alice using `shutdown_channel` with `force=false` and a fee rate of `1,000` shannons per kiloweight, then waited for the on-chain settlement transaction to confirm.

* **Settlement transaction:** `0x9be3c00059fd5dac102dadb5981450ba988f5946b2bfc2c5018053e2ffe4d551`

| Check | Result |
| :--- | :--- |
| **Channel state (both nodes)** | `Closed (COOPERATIVE)` |
| **Settlement transaction** | Committed |
| **Funding input spent** | `True` |
| **Input capacity** | 600 CKB |
| **Output capacity** | 599.99999472 CKB |
| **Closing fee** | 0.00000528 CKB |
| **Alice wallet (before / after)** | 9499.99999536 / 9987.99999008 CKB |
| **Bob wallet (before / after)** | 9899.99999754 / 10011.99999754 CKB |

Even though the final spendable channel balances were `388 CKB` and `12 CKB`, the settlement outputs also returned the reserved capacity, which is why both wallets increased by more than their spendable channel amounts. The closing fee (`0.00000528 CKB`) matched the exact difference between total input and output capacity.

**Evidence:**
* [Channel before closing](./05_channel_closing/01_channel_before_closing.png) · [Wallet balance before](./05_channel_closing/02_wallet_balance_before.png) · [Shutdown channel](./05_channel_closing/03_shutdown_channel.png) · [Channel closed](./05_channel_closing/04_channel_closed.png)
* [Settlement transaction](./05_channel_closing/05_settlement_transaction.png) · [Wallet balance after](./05_channel_closing/06_wallet_balance_after.png) · [Final verification](./05_channel_closing/07_final_verification.png)

---

## 8. Exercise 06 — Fiber Payment Playground

* **Folder:** [`06_fiber_payment_playground/`](./06_fiber_payment_playground/) · **Notes:** [`README.md`](./06_fiber_payment_playground/README.md)
* **Source:** [`backend/`](./06_fiber_payment_playground/backend/) · [`frontend/`](./06_fiber_payment_playground/frontend/)

To put the RPC calls together in a real UI, I built a small dashboard using React, TypeScript, and Vite for the frontend and Express for the backend. The backend proxies requests to Alice (`8227`) and Bob (`8237`), while the browser talks only to the backend API.

After closing the original channel in Exercise 05, I opened a fresh channel (`400 CKB` spendable on Alice's side) for this app. The dashboard shows node info, peer count, channel count, and outbound liquidity, along with forms to create invoices, send payments, and check payment status.

Bob first created a `10 CKB` test invoice (`test`). After a quick frontend update, Bob created another `10 CKB` invoice (`Fiber Playground Test Payment`), Alice paid it from the dashboard, and the payment status moved from `Created` to `Success`.

* **Payment hash:** `0x13f63a2404f183b91c4ccb343241e426048b03e8623d0d4c5c1949d057913b63`

| Node | Before | After | Change |
| :--- | :---: | :---: | :---: |
| **Alice** | 400 CKB | 390 CKB | -10 CKB |
| **Bob** | 0 CKB | 10 CKB | +10 CKB |
| **Total** | **400 CKB** | **400 CKB** | **0 CKB** |

The backend verification check passed all 5 assertions (`True` for payment success, invoice paid, Alice balance, Bob balance, and preserved total liquidity). I also tested entering plain text into the invoice field to confirm the frontend rejects invalid input before calling the backend.

While building the app, Bob initially failed to restart because the encrypted key password was missing, so I used the startup script and re-checked both RPC ports. I also fixed a `pnpm` build-script approval issue for `esbuild`, after which the frontend production build succeeded. This second channel is still open.

**Evidence:**
* [Backend RPC connection](./06_fiber_payment_playground/screenshots/01_backend_rpc_connection.png) · [Dashboard overview](./06_fiber_payment_playground/screenshots/02_dashboard_overview.png) · [Payment channel ready](./06_fiber_payment_playground/screenshots/03_payment_channel_ready.png) · [Create invoice](./06_fiber_payment_playground/screenshots/04_create_invoice.png)
* [Send payment](./06_fiber_payment_playground/screenshots/05_send_payment.png) · [Payment success](./06_fiber_payment_playground/screenshots/06_payment_success.png) · [Balance verification](./06_fiber_payment_playground/screenshots/07_balance_verification.png)

---

## 9. Problems I Worked Through

* **Windows node setup:** Separating ports, using `./fnn.exe` in PowerShell, and passing `FIBER_SECRET_KEY_PASSWORD` for the encrypted node key.
* **RPC payload format:** Fixing `get_invoice` to pass an object with `payment_hash` instead of a plain string, and checking final status instead of assuming `Created` means settled.
* **Debugging the dashboard:** When the frontend couldn't reach Bob, testing the local RPC ports directly made it obvious that Bob's node had stopped rather than there being a frontend bug.

---

## 10. What I Took Away from Week 3

The biggest takeaway was seeing off-chain liquidity move back and forth between two nodes without submitting a CKB transaction for every payment. Opening and closing a channel still hit CKB Testnet, while all the payments in between happen inside Fiber. Hands-on testing also made it clear why outbound liquidity, invoice expiry, and explicit status checks matter when building a payment UI.

---

## 11. Plans for Week 4

Next week, I plan to go back to CKB script development in Rust and spend more time on script execution and testing. I also want to keep this Fiber playground as a starting point for a future event-payment app.

---

## 12. Repository Structure

| Exercise | Directory | Screenshots |
| :--- | :--- | :---: |
| **01 — Fiber Network Setup** | [`01_fiber_setup/`](./01_fiber_setup/) | 9 |
| **02 — Channel Management** | [`02_channel_management/`](./02_channel_management/) | 7 |
| **03 — Invoice and Payment** | [`03_invoice_payment/`](./03_invoice_payment/) | 7 |
| **04 — Payment Testing** | [`04_payment_testing/`](./04_payment_testing/) | 7 |
| **05 — Channel Closing** | [`05_channel_closing/`](./05_channel_closing/) | 7 |
| **06 — Fiber Payment Playground** | [`06_fiber_payment_playground/`](./06_fiber_payment_playground/) | 7 |
| **Total** | **6 exercises** | **44** |

> **Note:** All exercises ran on CKB Testnet. Local node binaries, encrypted keys, `.env` files, and node databases are excluded from Git via `.gitignore`.
