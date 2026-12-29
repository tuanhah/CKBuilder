# Fiber Event Pass (Week 07)

Event ticketing MVP built on Nervos CKB Testnet and Fiber Network.

## Features

- **Organiser:** create and publish events, manage ticket inventory, issue CKB Spore + `ticket-state` tickets with UTXO Global Wallet, verify QR check-ins, and view ticket/merchant revenue.
- **Attendee:** browse published events, connect a CKB Testnet wallet, pay ticket invoices through the local Fiber multi-hop route (`Alice -> Bob -> Charlie`), view owned tickets, and generate check-in QR codes.
- **Merchant:** create on-site product orders (`Water`, `Coffee`, `Event Merchandise`), generate Fiber invoices, verify settlement, and track merchant revenue separately from ticket sales.

## Local Setup (Windows PowerShell)

Start the existing Week 06 Fiber nodes (`8227`, `8237`, `8247`) first, then run:

```powershell
cd D:\CKBuilder\week-07
pnpm install
pnpm run setup
pnpm run dev
pnpm run health
```

- Frontend: `http://127.0.0.1:5177`
- Backend: `http://127.0.0.1:3007`
- Stop app: `pnpm run stop`

## Scripts

- `pnpm run setup` — create `.env` if missing and run SQLite migrations
- `pnpm run health` — check SQLite, CKB Testnet RPC, Fiber nodes, and backend status
- `pnpm run dev` — start backend and frontend locally
- `pnpm run stop` — stop Week 07 backend and frontend processes
- `pnpm run test` — run unit and integration tests
- `pnpm run build` — run TypeScript checks and build the frontend

## Docs

- [docs/architecture.md](./docs/architecture.md)
- [report_week_07.md](./report_week_07.md)
