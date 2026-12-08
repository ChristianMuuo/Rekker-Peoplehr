# Rekker PeopleOS — Kenya Payroll Operations Manual

## 1. Monthly Payroll Cycle (Maker-Checker Workflow)
1. **Verify Active Statutory Schedule**: Confirm the effective-dated schedule (`effectiveFrom <= periodDate <= effectiveTo`) in **Payroll -> Statutory Configurations** covers the target pay period. Historical runs snapshot `statutoryConfigSnapshotJson` at creation so prior periods never drift when tax laws change.
2. **Generate Draft Run (Maker — Payroll Officer / HR Admin)**: Select period (e.g. `2026-12`), verify employee gross salaries and valid Kenyan phone numbers (`+2547...` or `+2541...`). Employees without valid MSISDNs are rejected cleanly at payout instead of falling back to dummy numbers.
3. **Anomaly Review**: Inspect NSSF cap, SHIF minimum (KES 300), and Housing Levy parity checks (`/api/payroll/anomalies`).
4. **Independent Approval (Checker — Finance Manager / Distinct HR Director)**: A separate authorized reviewer approves the run. In production, the creator is strictly blocked from self-approving.
5. **M-Pesa B2C Disbursement & Callback Reconciliation**:
   - Trigger disbursement with idempotency protection. Run status reflects real payout state (`disbursed` ONLY when 100% of items succeed; `partially_disbursed` when mixed; `disbursement_failed` when none succeed).
   - Daraja callbacks hit `POST /api/payroll/mpesa/callback` and `POST /api/payroll/mpesa/timeout`.
   - Use `GET /api/payroll/runs/:runId/reconciliation` to identify pending/failed items and `POST /api/payroll/runs/:runId/retry-failed` to re-queue failed payouts.
6. **Finance General Ledger Export**: Pull balanced double-entry cost-centre journals from `GET /api/payroll/runs/:runId/journal` mapped per employee department.
7. **Statutory Remittance**: Export KRA PAYE/P9A, NSSF, SHIF, and Housing Levy schedules prior to the 9th of the following month.
