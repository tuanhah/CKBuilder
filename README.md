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
| 5 | Advanced Scripts & Digital Assets | Planned |
| 6 | Advanced Fiber Integration | Planned |
| 7 | Fiber Event Pass — MVP Development | Planned |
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

---

## Upcoming Weeks

### 📒 Week 5 — Advanced Scripts & Digital Assets *(Planned)*
- **Exercise 01:** Molecule & Serialization — ticket schema, Rust/TypeScript encoding and decoding
- **Exercise 02:** sUDT & xUDT Lifecycle — issuance, transfer, split/merge and validation
- **Exercise 03:** Spore & Digital Tickets — minting, ownership inspection and transfer
- **Exercise 04:** Ticket Type Script — Type ID and one-time check-in state transitions
- **Exercise 05:** SSRI & Asset Inspection — script-sourced metadata and method calls
- **Exercise 06:** Digital Ticket Playground — wallet integration and Testnet check-in demo
- **Expected output:** Ticket prototype, contract tests and Testnet transaction records. Custom ticket state will remain separate from standard Spore Cells unless compatibility is verified.
- **Further reading:** RGB++, Nervos DAO and iCKB.

### 📓 Week 6 — Advanced Fiber Integration *(Planned)*
- **Exercise 01:** Fiber Network Topology — multi-node channels and routing
- **Exercise 02:** Payment Service — invoice creation, payment status and expiry handling
- **Exercise 03:** Channel Liquidity — inbound/outbound capacity and routing fees
- **Exercise 04:** Payment Reliability — timeouts, duplicate requests, retries and reconciliation
- **Exercise 05:** Order & Payment Integration — link orders to invoices and verify settlement status before fulfilment
- **Exercise 06:** Fiber Checkout Playground — QR invoice and end-to-end Testnet payment flow
- **Expected output:** Reusable payment service, checkout demo and integration test results.

### 📔 Week 7 — Fiber Event Pass: MVP Development *(Planned)*
- **Exercise 01:** Project Architecture — data model, event lifecycle and application setup
- **Exercise 02:** Event Management — organiser dashboard and ticket availability
- **Exercise 03:** Ticket Purchase — wallet connection and Fiber checkout
- **Exercise 04:** Digital Ticket Issuance — ownership verification and payment-to-ticket reconciliation
- **Exercise 05:** QR Check-in — ticket validation and duplicate check-in prevention
- **Exercise 06:** On-site Payments — merchant invoices and payment confirmation
- **Expected output:** Independent MVP covering event creation, ticket purchase, check-in and on-site payments.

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
