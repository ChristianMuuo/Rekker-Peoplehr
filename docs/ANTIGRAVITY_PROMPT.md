# Antigravity prompt: harden and complete Rekker PeopleOS + Trade

Paste everything below into Antigravity with the repository open. Start in planning mode.

---

You are working in the `Rekker-Peoplehr` pnpm monorepo (React 19 + Vite in `artifacts/peopleos`, Express 5 in `artifacts/api-server`, Drizzle/PostgreSQL in `lib/db`, Python ML in `services/ml-engine`). It serves Rekker Limited, a Kenyan manufacturer and distributor.

## Read first
`AGENTS.md`, `DEPLOYMENT.md`, `docs/ROADMAP.md`, `artifacts/api-server/src/routes/trade.ts`, `lib/db/src/schema/rekkerTrade.ts`, `lib/api-client-react/src/fallback-store.ts`. AGENTS.md is binding.

## Rules
- Work one phase at a time on its own branch and open a pull request. Do not push to `main`.
- Before each phase, show a plan (files, schema changes, tests, rollback) and wait for my approval.
- Keep working features. Do not rebuild anything that belongs to rekker.co.ke or shop.rekker.co.ke.
- Money is integer cents. Times are stored in UTC and shown in Africa/Nairobi.
- Contract first: edit the OpenAPI spec and regenerate clients; never hand-edit generated files.
- Never weaken or delete a test to make it pass. No new `any` or `@ts-ignore`.
- Never invent statutory rates, eTIMS or Daraja behaviour. Check official documentation and cite it in the PR. Ask me for credentials; never commit them.
- Demo data must be synthetic. No real companies, people, phone numbers or PINs.

## Gate for every phase
`pnpm install --frozen-lockfile`, `pnpm run lint`, `pnpm run typecheck`, `pnpm run test`, `pnpm run build`, and the Python tests all pass. Open each changed screen in the browser at 390px and 1366px, check the console, and attach screenshots.

## Phase 0: baseline
Run the gate and report results. Change nothing.

## Phase 1: Trade persistence
Replace the in-memory `DEMO_TRADE_*` arrays with Drizzle repositories and migrations. Every row has an organization ID and every query filters on it. Demo seed data loads only in demo mode. Order creation, stock reservation, invoicing and payment happen in database transactions.
Done when: data survives a restart, and tests prove one tenant cannot read another's records.

## Phase 2: business rules
- Order status is a state machine; invalid moves (including a second dispatch) return 409.
- Decide with me how overpayments work (reject, or hold as customer credit), then implement it.
- Payment references are unique; repeated M-Pesa callbacks have no extra effect.
- Credit limit changes and manual reconciliations need a second approver.
- Orders over the credit limit or with overdue invoices are held.
- Price overrides are a separate permission and are audit logged.
- Validate all request bodies with Zod.

## Phase 3: buyer portal
Add a buyer role tied to one business. Buyers see only their catalogue, prices, orders, invoices and statement. Test every route against cross-business access.

## Phase 4: integrations
M-Pesa STK push and C2B (sandbox first), then eTIMS through a certified provider behind an adapter interface. Until configured, endpoints return a clear "not configured" error and never simulate success in production.

## Phase 5: production readiness
Make the static mock fallback opt-in, deploy API + PostgreSQL + Clerk, replace hard-coded analytics figures with queries, add backups and a rehearsed restore, split `TradePage.tsx`, and lazy-load heavy chart bundles.

## Phase 6: field operations
Returns and credit notes, proof of delivery with photo and signature, offline rep visits and orders, SMS/WhatsApp notices with consent under the Data Protection Act 2019.

Report at the end of each phase: what changed, test output, what is still simulated, and what you need from me.
