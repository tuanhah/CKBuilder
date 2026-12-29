# Fiber Event Pass (Week 07 MVP) — Architecture

## 1. High-Level Overview

Fiber Event Pass is a single-workspace full-stack web application on Windows connecting:

- **Frontend (`http://127.0.0.1:5177`):** React 19 + Vite 8 + TypeScript + `@ckb-ccc/connector-react` (UTXO Global Wallet on CKB Testnet) + `qrcode` + `jsqr`.
- **Backend (`http://127.0.0.1:3007`):** Express 5 + TypeScript + Node 24 built-in `node:sqlite` (`.data/fiber_event_pass.db`).
- **CKB Layer 1 (`CKB Testnet / Pudge`):** Reuses the deployed Week 05 `ticket-state` Type Script (`code_hash: 0x34cb696634719fcbc251479bbc47ab850676545b3be8fad985327cd255cb45eb`) together with official Spore Protocol v2 via `@ckb-ccc/spore`.
- **Fiber Network (`fnn v0.10.1`, localhost-only):** Reuses the Week 06 3-node multi-hop topology:
  - `Alice (127.0.0.1:8227)`: Testnet payer node
  - `Bob (127.0.0.1:8237)`: Intermediate routing node
  - `Charlie (127.0.0.1:8247)`: Shared demo payment receiver (ticket & merchant invoices)

---

## 2. System Architecture Diagram

```mermaid
%%{init: {'theme': 'neutral'}}%%
flowchart LR
    subgraph Client["Browser Client (Localhost)"]
        FE["React + Vite Frontend\n127.0.0.1:5177\n(Organiser / Attendee / Merchant)"]
        WALLET["CCC SDK + UTXO Global Wallet\n(CKB Testnet Signer)"]
    end

    subgraph Server["Application Backend (Localhost)"]
        API["Express 5 API\n127.0.0.1:3007\n(Event / Order / Issuance / Check-in / Merchant)"]
        DB[("SQLite (node:sqlite)\n.data/fiber_event_pass.db")]
    end

    subgraph CKB["CKB Testnet (Pudge Layer 1)"]
        RPC["CKB Testnet RPC\ntestnet.ckbapp.dev"]
        SPORE["Spore Protocol v2\n(Standard NFT Ticket)"]
        TSTATE["ticket-state Type Script\n(Week 05, Type ID)"]
    end

    subgraph Fiber["Fiber Network (fnn v0.10.1, Localhost)"]
        ALICE["Alice (Payer)\n127.0.0.1:8227"]
        BOB["Bob (Router)\n127.0.0.1:8237"]
        CHARLIE["Charlie (Receiver)\n127.0.0.1:8247"]
    end

    FE -->|"REST /api/* (x-demo-role)"| API
    FE -->|"Connect, sign tx, signMessage"| WALLET
    WALLET -->|"Broadcast signed L1 tx"| RPC
    API -->|"Atomic SQLite reads/writes"| DB
    API -->|"Read-only tx & live Cell verify"| RPC
    RPC --- SPORE
    RPC --- TSTATE
    API -->|"send_payment / get_payment"| ALICE
    API -->|"Health check (read-only)"| BOB
    API -->|"new_invoice / get_invoice"| CHARLIE
    ALICE -->|"ChannelReady"| BOB
    BOB -->|"ChannelReady (0.1% fee)"| CHARLIE

    classDef bw fill:#ffffff,stroke:#111111,color:#111111,stroke-width:1px;
    class FE,WALLET,API,DB,RPC,SPORE,TSTATE,ALICE,BOB,CHARLIE bw;
```

---

## 3. Database Entities (`database/migrations/001_init.sql`)

| Table | Purpose | Key Constraints |
| --- | --- | --- |
| `users` | Local demo role identities (`organiser`, `attendee`, `merchant`) | `CHECK (role IN (...))` |
| `events` | Event metadata, price in shannons, inventory counters, status | `CHECK (available_tickets >= 0 AND available_tickets <= total_tickets)` |
| `ticket_types` | Ticket tier inventory per event | FK -> `events(id)` |
| `orders` | Attendee ticket reservations & Fiber settlement status | `status IN ('Pending','Paid','Expired','Cancelled')`, `late_settlement` flag |
| `payments` | Shared table for ticket & merchant Fiber invoices | `UNIQUE(invoice)`, `UNIQUE(payment_hash)`, `UNIQUE(idempotency_key)` |
| `tickets` | Issued CKB digital tickets (`spore_id`, `state_type_id`, `mint_tx_hash`) | `UNIQUE(order_id)`, `UNIQUE(spore_id)`, separate `onchain_verified` & `checked_in` |
| `ticket_issuance_jobs` | Restart-safe on-chain minting state machine | `UNIQUE(order_id)`, `UNIQUE(tx_hash)` |
| `checkin_challenges` | Short-lived (`120s`) single-use HMAC + wallet-signable check-in challenges | `UNIQUE(nonce)`, `consumed` flag |
| `checkins` | Confirmed check-ins (`offchain` or `onchain` mode) | `UNIQUE(ticket_id)`, `UNIQUE(challenge_id)` |
| `merchant_orders` | On-site merchant POS orders (separate from tickets) | `status`, `fulfilled` flag |
| `audit_logs` | Append-only audit trail for critical state changes | Indexed by `(entity_type, entity_id)` |

### Database Entity Relationship Diagram

```mermaid
%%{init: {'theme': 'neutral'}}%%
erDiagram
    events {
        TEXT id PK
        TEXT numeric_event_id UK
        TEXT organiser_id FK
        TEXT name
        TEXT price_shannons
        INTEGER total_tickets
        INTEGER available_tickets
        TEXT status
    }

    ticket_types {
        TEXT id PK
        TEXT event_id FK
        TEXT name
        TEXT price_shannons
        INTEGER total_quantity
        INTEGER available_quantity
    }

    orders {
        TEXT id PK
        TEXT event_id FK
        TEXT ticket_type_id FK
        TEXT attendee_wallet
        TEXT amount_shannons
        TEXT status
        INTEGER inventory_reserved
        INTEGER late_settlement
    }

    payments {
        TEXT id PK
        TEXT order_kind
        TEXT order_id
        TEXT receiver_node
        TEXT invoice UK
        TEXT payment_hash UK
        TEXT amount_shannons
        TEXT status
        TEXT idempotency_key UK
    }

    ticket_issuance_jobs {
        TEXT id PK
        TEXT order_id FK,UK
        TEXT event_id FK
        TEXT attendee_wallet
        TEXT status
        TEXT tx_hash UK
        TEXT spore_id
        TEXT state_type_id
    }

    tickets {
        TEXT id PK
        TEXT order_id FK,UK
        TEXT event_id FK
        TEXT owner_wallet
        TEXT spore_id UK
        TEXT state_type_id UK
        TEXT mint_tx_hash UK
        TEXT issuance_status
        INTEGER onchain_verified
        INTEGER checked_in
        TEXT onchain_checkin_tx_hash UK
    }

    checkin_challenges {
        TEXT id PK
        TEXT ticket_id FK
        TEXT event_id FK
        TEXT spore_id
        TEXT owner_wallet
        TEXT nonce UK
        TEXT hmac
        INTEGER expires_at
        INTEGER consumed
    }

    checkins {
        TEXT id PK
        TEXT ticket_id FK,UK
        TEXT event_id FK
        TEXT challenge_id FK,UK
        TEXT auth_method
        TEXT mode
        TEXT onchain_tx_hash UK
    }

    merchant_orders {
        TEXT id PK
        TEXT event_id FK
        TEXT product_name
        TEXT amount_shannons
        TEXT receiver_node
        TEXT status
        INTEGER fulfilled
    }

    events ||--o{ ticket_types : "has"
    events ||--o{ orders : "receives"
    ticket_types |o--o{ orders : "optional_tier"
    orders ||--o| payments : "order_kind=ticket"
    orders ||--o| ticket_issuance_jobs : "queues_one"
    events ||--o{ ticket_issuance_jobs : "tracks"
    orders ||--o| tickets : "issues_one"
    events ||--o{ tickets : "belongs_to"
    tickets ||--o{ checkin_challenges : "generates"
    events ||--o{ checkin_challenges : "scoped_to"
    tickets ||--o| checkins : "checked_in_once"
    events ||--o{ checkins : "recorded_for"
    checkin_challenges ||--o| checkins : "consumes_once"
    events |o--o{ merchant_orders : "optional_event"
    merchant_orders ||--o| payments : "order_kind=merchant"
```

---

## 4. Separated Lifecycles & State Transitions

1. **Event lifecycle:** `Draft` -> `Published` -> `Closed` / `Cancelled`. Only `Draft` events can be edited; only `Published` events accept reservations.
2. **Order & Inventory lifecycle:** Creating an order atomically decrements `available_tickets` (`WHERE status = 'Published' AND available_tickets >= 1`) before requesting a Fiber invoice. Expired unpaid reservations release seats back; if a late Fiber payment settles afterward, verification honors it (`Paid`, `late_settlement = 1`) rather than discarding user funds.
3. **Payment vs. Ticket Issuance:** Paying a Fiber invoice transitions `orders.status -> Paid` and creates one `ticket_issuance_jobs` row (`AwaitingSignature`). It does **not** fabricate an issued ticket. The organiser signs the CKB Testnet Spore + `ticket-state` mint transaction with UTXO Global Wallet; the backend immediately persists `tx_hash` (`Submitted`) before waiting for block commitment, then queries CKB Testnet RPC (`getTransaction` + `findSpore` + `ticket-state` cell) before marking `Verified`.
4. **Check-in lifecycle:** Attendee requests a `120s` single-use challenge bound to `(eventId, ticketId, sporeId, ownerWallet, nonce, action="checkin")` and optionally signs it with their connected wallet (`ccc.Signer.verifyMessage`). Organiser verification checks event match, HMAC, expiry, single-use nonce, live on-chain Spore ownership, and performs an atomic SQLite `UPDATE tickets SET checked_in = 1 WHERE checked_in = 0` (`mode = 'offchain'`). Optionally, the organiser can also sign the Week 05 `ticket-state` `Valid -> Used` transaction to upgrade the check-in to `mode = 'onchain'`.
5. **Capacity & Fee Boundary:** Attendee Fiber ticket prices (e.g. `10 CKB`) settle off-chain over Fiber channels. CKB Layer 1 Cell capacity (`~213 CKB` Spore + `~219 CKB` `ticket-state`) and L1 miner fees are funded by the organiser wallet during ticket issuance.

### Event and Ticket Lifecycle Diagram

```mermaid
%%{init: {'theme': 'neutral'}}%%
flowchart TD
    E1["1. Organiser Creates Event\n(events: Draft)"] --> E2["2. Organiser Publishes Event\n(events: Published)"]
    E2 --> O1["3. Attendee Reserves Ticket\n(Atomic available_tickets - 1\norders: Pending)"]
    O1 -->|"Reservation expires unpaid"| OEXP["Order Expired\n(Seat released back)"]
    O1 --> F1["4. Charlie Creates Fiber Invoice\n(payments: Pending, QR shown)"]
    F1 --> F2["5. Testnet Fiber Payment\n(Alice -> Bob -> Charlie)"]
    F2 --> F3["6. Backend Verifies on Charlie\n(hash, invoice, amount, currency, Paid)"]
    F3 -->|"Verified Paid"| O2["orders: Paid\n+ ticket_issuance_jobs: AwaitingSignature"]
    O2 --> I1["7. Organiser Signs L1 Mint\n(UTXO Global: Spore to Attendee\n+ ticket-state Valid)"]
    I1 --> I2["Persist tx_hash Immediately\n(jobs/tickets: Submitted)"]
    I2 --> I3["8. Verify on CKB Testnet RPC\n(txCommitted + sporeLive + ownerMatch)"]
    I3 --> T1["tickets: Verified (onchain_verified=1)"]
    T1 --> C1["9. Attendee Generates Check-in QR\n(120s nonce + HMAC + optional wallet sig)"]
    C1 --> C2{"10. Organiser Verifies QR\n(event, HMAC, expiry, live owner,\nconsumed=0, checked_in=0)"}
    C2 -->|"Valid first check-in"| C3["Off-chain Check-in Confirmed\n(Atomic SQLite: checked_in=1\ncheckins: mode=offchain)"]
    C2 -->|"Already used / replayed / invalid"| C4["Duplicate or Invalid\nCheck-in Rejected"]
    C3 -.->|"Optional: Organiser wallet signs\nticket-state Valid -> Used"| C5["On-chain Check-in Recorded\n(CKB Testnet Verified\ncheckins: mode=onchain)"]

    classDef bw fill:#ffffff,stroke:#111111,color:#111111,stroke-width:1px;
    class E1,E2,O1,OEXP,F1,F2,F3,O2,I1,I2,I3,T1,C1,C2,C3,C4,C5 bw;
```

---

## 5. Architecture & Lifecycle Summary

| Layer / Stage | Component / Table | Authority & Verification Rule |
| --- | --- | --- |
| **Frontend UI** | React 19 + Vite 8 (`127.0.0.1:5177`), CCC + UTXO Global Wallet | Builds & signs CKB L1 transactions and optional check-in signatures; never trusted for payment settlement. |
| **Backend API** | Express 5 (`127.0.0.1:3007`), `x-demo-role` server-side guards | Enforces role permissions, atomic inventory & check-in updates, and direct RPC verification. |
| **Persistence** | SQLite (`node:sqlite`, `.data/fiber_event_pass.db`) | 11 tables with `UNIQUE`, `CHECK`, and `FOREIGN KEY` constraints; separates payment, issuance, and check-in states. |
| **Fiber Payments** | `Alice (8227) -> Bob (8237) -> Charlie (8247)` (`fnn v0.10.1`) | Multi-hop off-chain settlement for ticket orders and on-site merchant orders; verified via receiver `get_invoice`. |
| **CKB Digital Tickets** | CKB Testnet (`Spore v2` + Week 05 `ticket-state` Type Script) | Organiser funds L1 Cell capacity; backend verifies tx commitment, live Spore owner, and `ticket-state` (`Valid`/`Used`). |
| **Check-in Control** | `checkin_challenges` (`120s`) + `checkins` (`UNIQUE(ticket_id)`) | Rejects static IDs, expired/replayed QRs, and duplicates atomically off-chain; optional on-chain `Valid -> Used` upgrade. |
