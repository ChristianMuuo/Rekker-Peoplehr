# Rekker PeopleOS and Trade: Review and Roadmap (December 2026)

## Where it stands
- The Vercel site is **frontend only**. Data shown there is sample data built into the browser bundle. Nothing is saved.
- Rekker Trade keeps all records **in server memory**. A restart loses every order, payment and approval.
- Parts of the Trade analytics screen show figures typed into the code (for example "127 Active Wholesaler Accounts" while the sample data has 4).

## Fix before any real use
1. Deploy the API and PostgreSQL; turn on Clerk sign-in.
2. Move Trade from in-memory arrays to Drizzle tables, with tenant scoping and migrations.
3. Decide overpayment rules (today an invoice can be paid beyond its balance).
4. Block a second dispatch of an order already dispatched.
5. Require a second approver for credit limits and manual payment reconciliation.
6. Turn the static mock fallback off by default in production builds (AGENTS.md rule 6).

## Features, in priority order
| # | Feature | Why it matters |
|---|---|---|
| 1 | Customer (buyer) login limited to its own orders and statements | Makes Trade a real B2B portal rather than an internal screen |
| 2 | Real M-Pesa STK push and C2B confirmation | Payments reconcile without retyping |
| 3 | KRA eTIMS integration through a certified provider | Invoices become legally valid |
| 4 | Stock ledger with reservations per warehouse | Prevents selling the same carton twice |
| 5 | Credit hold on overdue or over-limit accounts | Limits bad debt |
| 6 | Offline-capable rep app: visits, orders, photos | Field reps work with weak signal |
| 7 | Driver proof of delivery: signature, photo, GPS | Settles delivery disputes |
| 8 | SMS or WhatsApp order and statement notices | Reaches retailers where they are |
| 9 | Returns, damages and credit notes | Currently no way to reverse a sale |
| 10 | Sales targets linked to payroll commission | Connects Trade with PeopleOS |

## Code health
- Split `TradePage.tsx` (about 4,100 lines) and `App.tsx` by feature.
- Lazy-load chart libraries; the Reports chunk is about 750 kB.
- Replace `any` types (AGENTS.md rule 3).
- Serve the logo from this repo instead of hotlinking rekker.co.ke.
