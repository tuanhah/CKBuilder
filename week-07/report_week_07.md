# CKBuilder - Week 7 Learning Report

- **Programme:** Community Keeps Building - Builder Track
- **Date:** 25 December 2026
- **Environment:** Windows 11, PowerShell, Node.js `v24.14.1`, pnpm `11.5.1`, Rust `1.100.0`, Fiber `fnn v0.10.1`, `@ckb-ccc/connector-react 2.3.3`, `@ckb-ccc/core 1.25.1`, `@ckb-ccc/spore 1.6.19`, Express `5.3.0`, React `19.3.1`, Vite `8.4.6`, `node:sqlite`, UTXO Global Wallet (CKB Testnet)
- **Working directory:** `week-07/`

---

## 1. Overview

This week, I built **Fiber Event Pass**, a small event ticketing application using CKB and Fiber Network. My goal was to combine what I learned in Weeks 2 to 6 into one working Testnet MVP covering architecture, event management, ticket purchase, digital ticket issuance, QR check-in, and on-site payments.

I used AI assistance to draft the TypeScript services, SQLite schema, React pages, and automated tests. After that, I manually ran the Fiber nodes and local servers, connected UTXO Global Wallet on Testnet, approved the transactions, tested each flow, verified the database records, and captured the 13 screenshots.

---

## 2. Exercise 01: Project Architecture

I reused tested modules from earlier weeks inside one `pnpm` workspace under [`week-07/`](./):

- From Weeks 3 and 6: `fnn v0.10.1`, the three-node Fiber setup (`Alice 8227 -> Bob 8237 -> Charlie 8247`), `packages/shared/src/shannons.ts`, `FiberRpcClient`, `FiberPaymentService`, and `node:sqlite`.
- From Week 5: CCC Testnet wallet integration, the 93-byte Molecule `TicketState` codec, and the deployed `ticket-state` Type Script (`code_hash: 0x34cb696634719fcbc251479bbc47ab850676545b3be8fad985327cd255cb45eb`, live cell `0x988de9a06916157bf0740e8c2de37947ab8c54647ddae5b8aa56dd21c5a84a40:0x0`).

The Express backend runs on `127.0.0.1:3007` and Vite runs on `127.0.0.1:5177`. SQLite (`.data/fiber_event_pass.db`, [`001_init.sql`](./database/migrations/001_init.sql)) stores 11 application tables plus `schema_migrations` (`12` total) with `UNIQUE`, `CHECK`, and foreign-key constraints. Role switching uses a local `x-demo-role` header with backend route checks; this is demo-only, not production authentication.

`pnpm run health` verified the local setup before testing:

- **CKB Testnet (`https://testnet.ckbapp.dev/`):** `ONLINE`, tip `#23504442` (`#23504524` in UI)
- **Fiber (`v0.10.1`):** `alice` (`ready=1/1`, outbound `352.95 CKB`), `bob` (`ready=2/2`, `400.053 CKB`), `charlie` (`ready=1/1`, `46.997 CKB`)
- **Backend:** `ONLINE`, `db=True`, `multiHopReady=True` (confirms topology readiness, not an individual payment route)

- **Architecture:** [docs/architecture.md](./docs/architecture.md)
- **Screenshots (3):** [01_environment_health.png](./screenshots/01_environment_health.png) · [02_database_model.png](./screenshots/02_database_model.png) · [03_event_lifecycle.png](./screenshots/03_event_lifecycle.png)

---

## 3. Exercise 02: Event Management

Events in [`eventService.ts`](./apps/backend/src/services/eventService.ts) move from `Draft` to `Published`, `Closed`, or `Cancelled`. Only `Draft` events can be edited, and only `Published` events accept reservations.

Demo event created and published as Organiser:

- **Event ID:** `EVT-43E6B49B` (`CKB Builder Meetup`, `Hanoi`, `8 January 2027`, `17:00-20:00`)
- **Price and inventory:** `10 CKB`, `20` total tickets (`20/20` published; `19/20` verified in SQLite after Exercise 03)

Reservations decrement `available_tickets` atomically, and expired unpaid orders return seats to inventory. One limitation remains: if a released seat is sold to another attendee and the original Fiber invoice settles late, `verifyOrderSettlement` still marks the late order `Paid` (`late_settlement = 1`) even when `reserveTicketAtomic` returns `false`. Late-payment inventory reconciliation will need extra work in Week 8.

- **Screenshots (2):** [04_event_created.png](./screenshots/04_event_created.png) · [05_event_management.png](./screenshots/05_event_management.png)

---

## 4. Exercise 03: Ticket Purchase

To test ticket checkout ([`ticketOrderService.ts`](./apps/backend/src/services/ticketOrderService.ts)), UTXO Global Wallet supplies the attendee's CKB address, while Fiber payment runs through the controlled Alice node (`Pay with Testnet Fiber Node`) on the configured `Alice -> Bob -> Charlie` topology using idempotency key `ticket:<orderId>`. Fiber payment only confirms settlement; it does not automatically issue an on-chain ticket.

Verified live Testnet order:

- **Order ID:** `TORD-7CECBAF5` (`CKB Builder Meetup`, `10 CKB`, `Fibt`)
- **Attendee wallet:** `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgzpexytxe6t2pyzuut4qz07cl4es8hyqq3np2yp`
- **Payment hash:** `0x4772cc7cbe9f5ae466155e790ecb74ccf6ff46020d27cf092e159f42951c4390`
- **Recorded fee:** `0.01 CKB` (`1,000,000` shannons saved in SQLite `payments.fee_shannons` from Alice's `send_payment` result; the payment hash also appears in Alice's, Bob's, and Charlie's Fiber stores)
- **Result:** Verified on Charlie -> `Paid` (`Expires in: Settled`), initial issuance `AwaitingSignature`.

- **Screenshot (1):** [06_ticket_payment_verified.png](./screenshots/06_ticket_payment_verified.png)

---

## 5. Exercise 04: Digital Ticket Issuance

After paying through Fiber, I still needed to sign a separate CKB transaction to issue the ticket. I approved the mint transaction in UTXO Global Wallet ([`ckbWallet.ts`](./apps/frontend/src/services/ckbWallet.ts)), creating a standard Spore v2 NFT (`to: attendeeLock`) and a bound Week 05 `ticket-state` Cell (`Valid`). The transaction initially showed `Submitted` / `Pending`, so I waited for Testnet confirmation and clicked `Verify On-chain` again. Once committed (block `#23504577`), [`verifyOnchain.ts`](./packages/ckb/src/verifyOnchain.ts) confirmed the Spore Cell was live and belonged to the attendee.

| Field | Verified Value |
| --- | --- |
| Order / Ticket ID | `TORD-7CECBAF5` / `TKT-291C6530` (`JOB-032FC384`) |
| Mint Tx Hash | [`0x8d9f6b83c0a9076838a6238d1fcd0750cac187265aa13785432c5ffcb96cec1d`](https://pudge.explorer.nervos.org/transaction/0x8d9f6b83c0a9076838a6238d1fcd0750cac187265aa13785432c5ffcb96cec1d) |
| Spore ID | `0x0ff172ece10584941497131a17d6208197deb20f353f7a3f70ccb6aac8536316` |
| `ticket-state` Type ID | `0x635094ca5327da8966d29688ba288cc36dbff5fb1e150574d500a3a916b79137` |
| On-chain RPC Check | `txCommitted=true`, `sporeLive=true`, `ownerMatchesExpected=true`, `stateStatus=Valid` |

Inspecting the committed transaction shows the exact locked Cell capacities: `276 CKB` for the Spore Cell (`150` bytes) and `219 CKB` for `ticket-state` (`93` bytes). This `495 CKB` is locked storage capacity, not a miner fee or permanent loss, and is separate from the `10 CKB` Fiber price and the Layer 1 transaction fee. The same Testnet wallet acted as organiser and attendee in this demo.

- **Screenshots (2):** [07_payment_ticket_reconciliation.png](./screenshots/07_payment_ticket_reconciliation.png) · [08_onchain_ownership_verified.png](./screenshots/08_onchain_ownership_verified.png)

---

## 6. Exercise 05: QR Check-in

For event check-in ([`checkinService.ts`](./apps/backend/src/services/checkinService.ts)), plain ticket IDs are rejected and each scan requires a `120`-second challenge (`nonce` + server HMAC bound to event, ticket, Spore ID, and owner). Wallet-signature enforcement is optional by default in the scanner, though this live run used a signed `CkbSecp256k1` challenge.

Verified live check-in:

- **Ticket / Challenge / Check-in ID:** `TKT-291C6530` / `CHG-F9918A13` / `CHK-079DA332`
- **Result:** `auth_method = wallet_signature` (verified via `ccc.Signer.verifyMessage` + live Spore owner check), `mode = offchain` (atomic SQLite update).

When I tried to reuse the QR payload, the application rejected it because the challenge had expired. I then checked `My Tickets` and saw that the ticket was marked as `Used / Checked In` and QR generation was disabled. Because the QR expired first, that manual retry only tested expiration rather than duplicate check-in, and disabling the frontend button alone is not backend replay protection. I relied on the automated SQLite tests to verify consumed challenges, duplicate check-ins, wrong events, invalid tickets, and concurrent requests. The optional on-chain `Valid -> Used` transaction was not performed here, so `ticket-state` remains `Valid` on-chain.

- **Screenshots (3):** [09_generate_checkin_qr.png](./screenshots/09_generate_checkin_qr.png) · [10_ticket_checkin_success.png](./screenshots/10_ticket_checkin_success.png) · [11_used_ticket_qr_disabled.png](./screenshots/11_used_ticket_qr_disabled.png)

---

## 7. Exercise 06: On-site Payments

For on-site items (`Water 2 CKB`, `Coffee 5 CKB`, `Event Merchandise 10 CKB`), [`merchantService.ts`](./apps/backend/src/services/merchantService.ts) reuses `FiberPaymentService` without issuing tickets.

Verified live Testnet merchant order:

- **Merchant Order ID:** `MORD-590BC58E` (`Coffee`, `5 CKB`, `Event: None` / `event_id = null` in SQLite)
- **Payment hash:** `0x57d976e96a97ea5c534fba6537ae5228db527bb86ce70e430d1ecb8e9de100e1`
- **Recorded fee:** `0.005 CKB` (`500,000` shannons in SQLite `payments.fee_shannons`; hash also present in Alice's, Bob's, and Charlie's Fiber stores)
- **Status and revenue:** `Paid`, `Fulfilled: Yes`. Confirmed revenue showed `5 CKB` for merchant orders and `10 CKB` for ticket orders (`15 CKB` combined). Both currently share Charlie as the receiver node, so separate SQLite accounting does not mean separate receiving wallets or independent funds.

- **Screenshots (2):** [12_merchant_payment_verified.png](./screenshots/12_merchant_payment_verified.png) · [13_merchant_revenue.png](./screenshots/13_merchant_revenue.png)

---

## 8. Testing, Limitations, and Week 8 Plan

### Build and Automated Tests

- **Build (`pnpm run build`):** `0` TypeScript errors; Vite frontend build finished in `1.28s`.
- **Automated suite (`pnpm run test:report`, [`results/test-results.json`](./results/test-results.json)):** **18/18 passed** across 6 suites (`0` failed): `event_inventory.test.ts` (4/4), `payment_service.test.ts` (6/6), `issuance_workflow.test.ts` (3/3), `checkin_security.test.ts` (3/3), `merchant_payment.test.ts` (1/1), and `full_mvp_api.test.ts` (1/1).
- These tests use real SQLite persistence and real CCC Molecule/signature verification (`SignerCkbPrivateKey`) with **mocked Fiber and CKB RPCs**, separate from the live Testnet transactions in Sections 4 to 7.

### Limitations and Week 8 Plan

- `x-demo-role` is a local demo switcher, not production authentication.
- Organiser and attendee shared one Testnet wallet; ticket and merchant payments shared Charlie.
- Optional on-chain `Valid -> Used` check-in was not run live.
- Late-payment inventory reconciliation can still exceed `total_tickets` if a released seat was resold before late settlement.

In Week 8, I will focus on end-to-end testing with separate wallets, security review, reliability testing, Testnet deployment setup, documentation, and the final demo.

### What I Learned

Running the full flow on Testnet made the split between Fiber and CKB Layer 1 clear. Fiber payments settled in seconds, while minting the Spore and `ticket-state` Cells required signing a separate Layer 1 transaction and waiting for confirmation before ownership verified. Seeing a reused check-in QR expire after 120 seconds showed why short-lived challenges matter, and keeping merchant orders separate prevented a coffee payment from mixing with ticket issuance and Cell capacity.

Thank you for your time and guidance.
