# CKBuilder Learning

Repository tracking my learning progress and development logs for the **[Community Keeps Building (CKBuilder)](https://nervoscatalyst.org/community-keeps-building)** Builders' Track on Nervos CKB.

---

## Learning Roadmap

| Week | Focus | Status |
| --- | --- | --- |
| 1 | CKB Fundamentals | Completed |
| 2 | CCC SDK & dApp Development | Completed |
| 3 | Fiber Network | Completed |
| 4 | Rust & CKB Scripts | Completed |
| 5 | Advanced Scripts & Digital Assets | Completed |
| 6 | Advanced Fiber Integration | Completed |
| 7 | Fiber Event Pass — MVP Development | Completed |
| 8 | Fiber Event Pass — Testing & Release | Planned |

---

## Weekly Reports

### 📘 [Week 1 Learning Report](./week-01/report_week_01.md) *(15 November 2026)*
- **Environment:** Windows, Antigravity, OffCKB Devnet, Cargo, `ckb-debugger`
- **Exercise 1:** [Transfer CKB](./week-01/screenshots/transfer-ckb/)
- **Exercise 2:** [Store Data on Cell](./week-01/screenshots/store-data-on-cell/)
- **Exercise 3:** [Create Fungible Token (xUDT)](./week-01/screenshots/fungible-token/)
- **Exercise 4:** [Create DOB (Spore Protocol)](./week-01/screenshots/create-dob/)
- **Exercise 5:** [Build a Simple Lock](./week-01/screenshots/simple-lock/)
- **Evidence:** Supporting transaction logs & screenshots in [`week-01/screenshots/`](./week-01/screenshots/)

### 📗 [Week 2 Learning Report](./week-02/report_week_02.md) *(17 November 2026)*
- **Environment:** Windows, Antigravity, TypeScript, React, Vite, CCC (`@ckb-ccc/ccc`), CKB Testnet
- **Exercise 01:** [CCC Playground — First Queries](./week-02/01_ccc_playground/)
- **Exercise 02:** [CCC API — Block & Cell Inspection](./week-02/02_ccc_api/)
- **Exercise 03:** [Wallet Integration — UTXO Global & React](./week-02/03_wallet_integration/)
- **Exercise 04:** [Transaction Building — Constructing, Signing & Sending](./week-02/04_transaction_building/)
- **Exercise 05:** [First CKB dApp — CKB Transaction Explorer](./week-02/05_first_dapp/)
- **Exercise 06:** [Testnet Verification — CLI Script & Live Cell Check](./week-02/06_testnet_verification/)
- **Evidence:** Source code & 17 verification screenshots organised across [`week-02/`](./week-02/)

### 📙 [Week 3 Learning Report](./week-03/report_week_03.md) *(28 November 2026)*
- **Environment:** Windows, Antigravity, Fiber Network (`0.10.1`), `ckb-cli`, React, Vite, Express, CKB Testnet
- **Exercise 01:** [Fiber Network Setup](./week-03/01_fiber_setup/)
- **Exercise 02:** [Channel Management](./week-03/02_channel_management/)
- **Exercise 03:** [Invoice and Payment](./week-03/03_invoice_payment/)
- **Exercise 04:** [Payment Testing](./week-03/04_payment_testing/)
- **Exercise 05:** [Channel Closing](./week-03/05_channel_closing/)
- **Exercise 06:** [Fiber Payment Playground](./week-03/06_fiber_payment_playground/)
- **Evidence:** Playground source code & 44 verification screenshots organised across [`week-03/`](./week-03/)

### 📕 [Week 4 Learning Report](./week-04/report_week_04.md) *(7 December 2026)*
- **Environment:** Windows, Antigravity, Rust (`1.100.0`, `riscv64imac-unknown-none-elf`), `ckb-std`, `ckb-debugger`, `ckb-testtool`, CCC (`@ckb-ccc/connector-react`), React, Vite, CKB Testnet
- **Exercise 01:** [Rust & CKB Script Environment](./week-04/01_rust_environment/)
- **Exercise 02:** [CKB Script Basics — Arguments, Syscalls & Errors](./week-04/02_script_basics/)
- **Exercise 03:** [Custom Lock Script — Hash Lock](./week-04/03_custom_lock_script/)
- **Exercise 04:** [Custom Type Script — On-chain Counter](./week-04/04_custom_type_script/)
- **Exercise 05:** [Script Testing, Integration Testing & Cycle Analysis](./week-04/05_script_testing/)
- **Exercise 06:** [On-chain Counter Playground (CKB Testnet)](./week-04/06_counter_playground/)
- **Evidence:** Rust contracts, `ckb-testtool` suites, Testnet dApp & 34 verification screenshots organised across [`week-04/`](./week-04/)

### 📒 [Week 5 Learning Report](./week-05/report_week_05.md) *(14 December 2026)*
- **Environment:** Windows, Rust (`1.100.0`, `riscv64imac-unknown-none-elf`), `ckb-std`, `ckb-testtool`, `ckb-debugger`, CCC (`@ckb-ccc/connector-react 2.3.2`, `@ckb-ccc/spore`, `@ckb-ccc/ssri`), React, Vite, CKB Testnet
- **Exercise 01:** [Molecule & Tokens](./week-05/01_molecule_tokens/) — ticket Molecule schema (Rust & TypeScript compatibility), sUDT & xUDT lifecycle and conservation rules
- **Exercise 02:** [Digital Assets](./week-05/02_digital_assets/) — Spore Protocol & DOB ownership inspection, transfer, and non-custodial atomic swap demonstration
- **Exercise 03:** [Advanced Scripts](./week-05/03_advanced_scripts/) — Rust `ticket-state` Type Script (Type ID, `Valid -> Used`, Spore binding, organizer authorization), SSRI inspection, `ckb-testtool` & `ckb-debugger` cycle analysis
- **Exercise 04:** [Ticket Playground](./week-05/04_ticket_playground/) — minimal black-and-white React + CCC dApp for Testnet ticket minting, inspection, transfer, and check-in
- **Evidence:** Rust contracts, `ckb-testtool` suites, Testnet dApp, 4 committed Testnet transactions & 9 verification screenshots organised across [`week-05/`](./week-05/)
- **Further reading:** RGB++, Nervos DAO & iCKB

### 📓 [Week 6 Learning Report](./week-06/report_week_06.md) *(22 December 2026)*
- **Environment:** Windows, Node.js `v24.14.1`, pnpm `11.5.1`, Fiber Network (`0.10.1`), `ckb-cli 1.12.0`, Express, React, Vite, `node:sqlite`, CKB Testnet
- **Exercise 01:** [Fiber Network Topology & Multi-hop Routing](./week-06/01_fiber_topology/) — 3-node Testnet topology (`Alice -> Bob -> Charlie`) and live multi-hop payment verification
- **Exercise 02:** [Payment Service & Reliability](./week-06/02_payment_service/) — reusable Fiber JSON-RPC payment service with idempotency, expiry checks, timeout handling, and reconciliation (8/8 tests)
- **Exercise 03:** [Channel Liquidity & Routing Fees](./week-06/03_channel_liquidity/) — forward/reverse multi-hop balance tracking, routing fees, and insufficient-liquidity rejection
- **Exercise 04:** [Order & Payment Integration](./week-06/04_order_payment/) — SQLite-backed order persistence, server-side invoice verification, atomic fulfillment, and restart recovery (6/6 tests)
- **Exercise 05:** [Fiber Checkout Playground](./week-06/05_fiber_checkout/) — Express + React QR checkout demo verified end-to-end on CKB Testnet
- **Evidence:** Source code, 14/14 automated tests, live Testnet checkout & 9 verification screenshots organised across [`week-06/`](./week-06/)

### 📔 [Week 7 Learning Report](./week-07/report_week_07.md) *(25 December 2026)*
- **Environment:** Windows, Node.js `v24.14.1`, pnpm `11.5.1`, Fiber Network (`0.10.1`), `@ckb-ccc/connector-react 2.3.3`, `@ckb-ccc/spore 1.6.19`, Express, React, Vite, `node:sqlite`, UTXO Global Wallet (CKB Testnet)
- **Exercise 01:** Project Architecture — monorepo setup, 11-table SQLite schema, localhost Express/React stack, CKB Testnet & Fiber 3-node health checks
- **Exercise 02:** Event Management — Draft/Publish lifecycle, atomic ticket inventory reservation, and expiry release (`EVT-43E6B49B`)
- **Exercise 03:** Ticket Purchase — multi-hop Fiber checkout (`Alice -> Bob -> Charlie`) with receiver-side settlement verification (`TORD-7CECBAF5`)
- **Exercise 04:** Digital Ticket Issuance — real CKB Testnet Spore v2 NFT + Week 05 `ticket-state` minting and live Cell ownership verification (`TKT-291C6530`)
- **Exercise 05:** QR Check-in — short-lived `CkbSecp256k1` wallet-signed check-in challenge and atomic SQLite check-in (`CHK-079DA332`)
- **Exercise 06:** On-site Payments — Merchant Fiber POS (`MORD-590BC58E`) with separate ticket and merchant revenue tracking
- **Evidence:** Integrated MVP in [`week-07/`](./week-07/), 18/18 automated tests, committed Testnet mint & Fiber payments, and 13 verification screenshots in [`week-07/screenshots/`](./week-07/screenshots/)

---

## Upcoming Weeks

### 📚 Week 8 — Fiber Event Pass: Testing & Release *(Planned)*
- **Exercise 01:** End-to-End Testing — organiser, attendee and merchant workflows
- **Exercise 02:** Security Review — authorisation, replay protection, key handling and RPC access
- **Exercise 03:** Reliability Testing — failed payments, concurrent check-ins and recovery
- **Exercise 04:** Deployment — HTTPS, persistent storage, monitoring and Testnet configuration
- **Exercise 05:** Documentation — setup guide, architecture, limitations and test evidence
- **Exercise 06:** Final Demo & Learning Report — complete user journey and project review
- **Expected output:** Deployed Testnet MVP, reproducible setup, demo and final report. Mainnet readiness will require further security and operational review.

---

## Final Project — Fiber Event Pass

I plan to build a small event platform using Nervos CKB for digital ticket ownership and Fiber Network for payments. The main goal is to bring together ticket purchases, QR check-in and on-site payments in one application.

The project will be developed independently using CKB and Fiber tooling. I will keep the first version focused on a working Testnet flow and document any limitations before considering real-world deployment.

The roadmap is my own learning plan based on the CKBuilder Handbook and may change depending on progress and mentor feedback. Weekly reports will be added as each week is completed.
