# CKBuilder — Week 5 Learning Report

- **Programme:** Community Keeps Building — Builder Track
- **Date:** 14 December 2026
- **Environment:** Windows 11, PowerShell, Rust (`1.100.0`, `riscv64imac-unknown-none-elf`), `ckb-std 1.1.0`, `ckb-testtool 1.1.1`, `ckb-debugger 1.1.1`, Node.js `v24.14.1`, pnpm `11.5.1`, `@ckb-ccc/connector-react 2.3.2`, UTXO Global Wallet (CKB Testnet)
- **Working directory:** `week-05/`

---

## 1. Overview

In Week 4, I learned how to write and test basic Lock and Type Scripts in Rust and deployed a simple counter to CKB Testnet. This week, I continued working with CKB scripts and started learning how to create and manage digital tickets on-chain.

To keep the repository small and avoid duplicating dependencies, I organized the Week 5 topics into four connected exercises under one shared `pnpm` workspace:

1. **Molecule & Tokens** — cross-language Molecule serialization (`Rust` and `TypeScript`) and sUDT/xUDT fungible token rules.
2. **Digital Assets** — Spore Protocol / DOB ownership inspection on Testnet and non-custodial atomic swap transaction building.
3. **Advanced Scripts** — a custom `ticket-state` Type Script in Rust using Type ID, organizer authorization, Spore binding, and SSRI inspection.
4. **Ticket Playground** — a minimal black-and-white React dApp tying everything together on CKB Testnet.

The goal was to build a small, working ticket prototype that I can later connect to Fiber payments in Week 6 for my Fiber Event Pass project.

---

## 2. Exercise 01 — Molecule & Fungible Tokens

### Molecule Serialization

In Week 4, I only stored a simple counter in Cell Data. This week, I needed to store more information for each ticket, so I tried using Molecule and defined a small `TicketState` table in [`schema/ticket.mol`](./01_molecule_tokens/schema/ticket.mol):

```mol
array Byte32 [byte; 32];
array Uint64 [byte; 8];

table TicketState {
    spore_id: Byte32,
    organizer_lock_hash: Byte32,
    event_id: Uint64,
    status: byte,
}
```

I implemented the encoder/decoder in Rust (`no_std` crate `rust-molecule`) and in TypeScript (`ts/ticketCodec.ts` using `ccc.mol.table`), and confirmed that both produced the exact same 93-byte output (20-byte header + 73 bytes of fields). I also ran negative tests for truncated payloads, corrupted headers, and invalid status values. One small issue I hit during testing was using `ccc.mol.Byte` for `status`, which encoded JavaScript `0` as zero bytes; switching to `ccc.mol.Uint8` fixed the mismatch so Rust and TypeScript matched byte-for-byte. Storing this 93-byte payload in a Cell with standard Lock and Type Scripts requires a minimum occupied capacity of `219 CKB` (`126 B` cell output + `93 B` data).

### Fungible Tokens (sUDT & xUDT)

For fungible tokens, I revisited the Week 1 token concepts and tested both local validation rules and live CKB Testnet RPC reads in [`token_lifecycle.ts`](./01_molecule_tokens/ts/token_lifecycle.ts):

- Verified on CKB Testnet (`Tip #23380258`) that `KnownScript.XUdt` (`code_hash: 0x25c29dc3...0975bb`, `hash_type: type`) has a live `CellDep` (`0xbf6fb538...`).
- Calculated minimum occupied capacity for an xUDT Cell (`130 B` output + `16 B` `u128` LE amount = `146 CKB`).
- Verified issuance in owner mode (`0 -> 1,000`), transfer with split (`1,000 -> 300 + 700`), merge (`700 + 250 -> 950`), rejection of unauthorized minting (`1,000 -> 1,001` without issuer lock), and rejection of buffers shorter than 16 bytes.

The main difference between sUDT and xUDT became clearer here: sUDT only puts a 32-byte `owner_lock_hash` in `args` with fixed conservation rules, while xUDT adds 4-byte `flags` and optional extension scripts while staying backward-compatible with the 16-byte `u128` little-endian format when `flags = 0x00000000`.

- **Folder:** [01_molecule_tokens](./01_molecule_tokens/)
- **Screenshots (2):** [01_molecule_compat.png](./01_molecule_tokens/screenshots/01_molecule_compat.png) · [02_token_lifecycle.png](./01_molecule_tokens/screenshots/02_token_lifecycle.png)

![Exercise 01 Molecule Compatibility](./01_molecule_tokens/screenshots/01_molecule_compat.png)

---

## 3. Exercise 02 — Digital Assets (Spore & Atomic Exchange)

For digital tickets, I used the official Spore Protocol v2 via `@ckb-ccc/spore` instead of inventing a custom NFT format.

In [`spore_inspect.ts`](./02_digital_assets/ts/spore_inspect.ts), I queried CKB Testnet (`Tip #23380273`), confirmed the official Spore v2 `CellDep` (`0xe71e3d37...:0x0`, `hash_type: data1`) is live, and decoded live `dob/0` Spore Cells directly from the chain. Querying the Cell's Lock Script on-chain gives the authoritative owner address without relying on any backend database.

To understand how CKB handles trustless trades (the pattern behind CKB DEX), I built [`atomic_swap_demo.ts`](./02_digital_assets/ts/atomic_swap_demo.ts). It constructs an unsigned two-party swap transaction:

- **Input 0 (Seller):** Spore Ticket Cell
- **Input 1 (Buyer):** `400 CKB` funding Cell
- **Output 0 (Buyer):** same Spore Type Script and packed `SporeData` (`237 CKB`), Lock Script changed to Buyer
- **Output 1 (Seller):** `250 CKB` payment
- **Output 2 (Buyer):** `149.999 CKB` change (`0.001 CKB` fee)

Because CKB validates all inputs and outputs together, either both sides settle or the transaction fails. Neither user shares a private key: the seller signs Witness 0 and the buyer signs Witness 1. The clear limitation of this simple version is that both parties must interactively sign the exact same transaction hash; an asynchronous marketplace needs an on-chain Order Lock Script so a taker can fill an open listing without the maker online.

- **Folder:** [02_digital_assets](./02_digital_assets/)
- **Screenshots (2):** [01_spore_inspection.png](./02_digital_assets/screenshots/01_spore_inspection.png) · [02_atomic_swap_demo.png](./02_digital_assets/screenshots/02_atomic_swap_demo.png)

![Exercise 02 Atomic Swap Demo](./02_digital_assets/screenshots/02_atomic_swap_demo.png)

---

## 4. Exercise 03 — Advanced Scripts (`ticket-state`, Type ID & SSRI)

A standard Spore Cell already has its own Type Script and immutable content, so I cannot attach a second Type Script to the same Cell. Instead, I kept the Spore NFT standard and created a separate Rust Type Script, [`ticket-state`](./03_advanced_scripts/contracts/ticket-state/src/main.rs), that tracks check-in state (`Valid -> Used`) and binds to a specific Spore via `spore_id`.

The contract reuses the `rust-molecule` crate from Exercise 01 and enforces:

- **Type ID (`ckb_std::type_id::check_type_id(0, 32)`):** guarantees each Ticket State Cell has a unique 32-byte identity (`blake2b(inputs[0] || output_index)`) and prevents duplicate state cells.
- **Creation (`0 -> 1`):** status must be `Valid (0)`, `spore_id` and `organizer_lock_hash` must be non-zero, and at least one transaction input must match `organizer_lock_hash`.
- **Check-in (`1 -> 1`):** `spore_id`, `organizer_lock_hash`, and `event_id` cannot change; transition must be `Valid (0) -> Used (1)`; an already `Used` ticket is rejected with code `7` (blocking both duplicate check-ins and resets to `Valid`); organizer input must be present (code `8`); and the bound Spore Cell must appear in `CellDeps` or `Inputs` (code `10`) so a state cell cannot be checked in for an unrelated asset.
- **Destruction (`1 -> 0`):** rejected with code `11` so a used ticket cannot be burned to erase history.

When building on Windows, default `ckb-std` features tried to compile C helpers with Clang. Switching `Cargo.toml` to `default-features = false` with `["allocator", "ckb-types", "dummy-atomic", "type-id"]` resolved it cleanly. The compiled RISC-V binary is `29,520` bytes (`28.83 KiB`, SHA-256 `660D1068...14478D`).

### Testing, Debugger Replay & SSRI

All 10 `ckb-testtool 1.1.1` integration tests passed (`TS01`–`TS10`):

| Test Case | Expected / Actual Result | Cycles |
| --- | --- | ---: |
| `TS01` Valid ticket creation (Type ID + organizer) | Accepted (`0`) | 39,995 (tx) |
| `TS02` Valid first check-in (`Valid -> Used`) | Accepted (`0`) | 39,009 (tx) / 36,902 (`ckb-debugger`) |
| `TS03` Duplicate check-in (`Used -> Used`) | Rejected (`Inputs[0].Type`, code `7`) | — |
| `TS04` Reset attempt (`Used -> Valid`) | Rejected (`Inputs[0].Type`, code `7`) | — |
| `TS05` Invalid initial status (`Used`) | Rejected (`Outputs[0].Type`, code `6`) | — |
| `TS06` Unauthorized check-in (no organizer input) | Rejected (`Inputs[0].Type`, code `8`) | — |
| `TS07` Malformed ticket data (4 bytes) | Rejected (`Outputs[0].Type`, code `5`) | — |
| `TS08` Identity modification (`spore_id` changed) | Rejected (`Inputs[0].Type`, code `9`) | — |
| `TS09` Missing bound Spore Cell | Rejected (`Inputs[0].Type`, code `10`) | — |
| `TS10` Destruction (`1 -> 0`) & forged Type ID | Rejected (codes `11` & `12`) | — |

Exporting `TS02` to `results/sample_checkin_tx.json` and replaying it with `ckb-debugger --tx-file results/sample_checkin_tx.json --script input.0.type` returned `Run result: 0` in `36,902` single-script cycles (matching `39,009 - 2,107` from `ckb-testtool`).

For **SSRI** (`ts/ssri_inspect.ts`), I used `@ckb-ccc/ssri` to verify official method path derivation (`ckb_hash(utf8)[0..8]`) for `SSRI.version`, `SSRI.get_methods`, `SSRI.has_methods`, and `UDT.*` methods, and initialized `ccc.ssri.Trait` against Testnet xUDT (`0xbf6fb538...:0x0`). Because I do not have a local `ckb-ssri-server` running, live SSRI RPC execution remains a documented limitation, though the script supports `SSRI_SERVER_URL` when a server is available.

- **Folder:** [03_advanced_scripts](./03_advanced_scripts/)
- **Screenshots (2):** [01_contract_build_and_tests.png](./03_advanced_scripts/screenshots/01_contract_build_and_tests.png) · [02_debugger_and_ssri.png](./03_advanced_scripts/screenshots/02_debugger_and_ssri.png)

![Exercise 03 Integration Tests](./03_advanced_scripts/screenshots/01_contract_build_and_tests.png)

---

## 5. Exercise 04 — Ticket Playground (CKB Testnet)

I built a plain black-and-white React + Vite dApp (`04_ticket_playground/`) reusing `ticketCodec.ts` and `@ckb-ccc/connector-react`. All transactions are built unsigned in the browser and signed in UTXO Global Wallet.

During testing, I ran into two small bugs and fixed both:
1. Setting `capacity: 0n` temporarily before computing Type ID during deployment caused CCC to throw an occupied-capacity error, which my error mapper mislabeled as insufficient balance. Pre-calculating occupied capacity with a 32-byte placeholder Type ID fixed it.
2. On the second check-in attempt, the client-side error `"Duplicate check-in rejected..."` matched a generic `"reject"` check and displayed `"Signature rejected in wallet."`. Checking for `"duplicate check-in"` first fixed the message.

### Verified CKB Testnet Transactions (4/4 Committed)

- **Contract `ticket-state` (`hash_type = "type"`, Type ID):** `code_hash = 0x34cb696634719fcbc251479bbc47ab850676545b3be8fad985327cd255cb45eb`
- **Ticket Spore ID:** `0x356790893ed601dcaf6f389dd9937e111780db5b3ca8ed421626d45fc4c85008` (`213 CKB`)
- **Ticket State Type ID:** `0xa97b78be76dddc382c0ab748858d786328e44be3671d109df34cac0e37a5be6d` (`219 CKB`, final status byte `1 = Used`)

| Step | Action | Detail | Transaction Hash | Status |
| --- | --- | --- | --- | --- |
| 1 | Deploy | `ticket-state` (`29,520 B`, `29,646 CKB`) | [`0x988de9a06916157bf0740e8c2de37947ab8c54647ddae5b8aa56dd21c5a84a40`](https://pudge.explorer.nervos.org/transaction/0x988de9a06916157bf0740e8c2de37947ab8c54647ddae5b8aa56dd21c5a84a40) | Committed |
| 2 | Mint Ticket | Spore NFT + `ticket-state` (`Valid`) | [`0xe9e77155ce244f4d25471efc7f9184993a50a46bb37faa6a51d7477071278eb3`](https://pudge.explorer.nervos.org/transaction/0xe9e77155ce244f4d25471efc7f9184993a50a46bb37faa6a51d7477071278eb3) | Committed |
| 3 | Transfer | Spore transferred on-chain | [`0x1ed3e41199e0f8cfe728b3f06360702b406107fd13cbc7c31ac737db4687a3fe`](https://pudge.explorer.nervos.org/transaction/0x1ed3e41199e0f8cfe728b3f06360702b406107fd13cbc7c31ac737db4687a3fe) | Committed |
| 4 | Check In | `Valid -> Used` (with Spore CellDep) | [`0x55828b348dfcfedd94542e127a1304cb848b898f58c5e9e3d19c8cc377e678d6`](https://pudge.explorer.nervos.org/transaction/0x55828b348dfcfedd94542e127a1304cb848b898f58c5e9e3d19c8cc377e678d6) | Committed |

The app also generates a simple QR code containing the `Spore ID` for quick lookup, with an explicit note that QR codes are never proof of ownership—actual owner and `Valid`/`Used` status are always read from CKB Testnet RPC.

- **Folder:** [04_ticket_playground](./04_ticket_playground/)
- **Screenshots (3):** [01_wallet_and_deploy.png](./04_ticket_playground/screenshots/01_wallet_and_deploy.png) · [02_mint_and_inspect.png](./04_ticket_playground/screenshots/02_mint_and_inspect.png) · [03_transfer_and_checkin.png](./04_ticket_playground/screenshots/03_transfer_and_checkin.png)

![Exercise 04 Mint and Inspect](./04_ticket_playground/screenshots/02_mint_and_inspect.png)

![Exercise 04 Transfer and Check In](./04_ticket_playground/screenshots/03_transfer_and_checkin.png)

---

## 6. Further Reading & Reflections

I also reviewed three supplementary protocol topics: **RGB++** (isomorphic binding between Bitcoin UTXOs and CKB Cells), **Nervos DAO** (two-phase deposit/withdraw state machine for secondary issuance compensation), and **iCKB** (liquid staking tokenizing Nervos DAO deposits as xUDT).

The most interesting part for me this week was figuring out how to store a ticket's check-in status without changing the original Spore Cell. I learned that I could use a separate Cell with my own Type Script to manage this state and link it back to the Spore by its ID.

---

## 7. Plan for Week 6 — Advanced Fiber Integration

Next week, I plan to return to Fiber Network and build a small payment service (invoice creation, expiry, retries, and order-to-invoice reconciliation) so that paying a Fiber invoice can trigger issuing the Spore + `ticket-state` ticket built this week.

If you have any feedback on the two-cell ticket design (Spore + `ticket-state`) or how best to link Fiber invoice settlement to ticket minting in Week 6, I would appreciate your thoughts.

Thank you for your time and guidance.
