# Rekker PeopleOS — Master Production Transformation Plan

**Branch:** `feat/rekker-production-transformation`  
**Audit Baseline:** [PHASE_ZERO_AUDIT.md](./PHASE_ZERO_AUDIT.md)  
**Policy:** Truthful maturity states only (`Production Ready`, `Configured / Awaiting Credentials`, `Operational with Limitations`, `Preview`, `Concept`, `Disabled`). No silent fallbacks in production. Zero `any`, zero `@ts-ignore`.

---

## Sprint Plan & Execution Order

### Sprint 1 — Critical CI, Auth & Security Foundation (ACTIVE)
1. **Argon2 Runtime Compatibility (`authService.ts`, `package.json`, `pnpm-workspace.yaml`, `build.mjs`)** — Replace Node 25-only `crypto.argon2` with `@node-rs/argon2` (Node 18+ / CI Node 22 compatible), add automatic rehash detection via `parseOptions`. **Status: Implemented, verified locally across lint/typecheck/119 tests/build.**
2. **CI Pipeline Hardening (`.github/workflows/ci.yml`)** — Add `pnpm run lint`, PostgreSQL 16 service migration check across `0001`–`0008`, separated build reporting, Python ML suite, and security checks.
3. **CSRF Double-Submit Enforcement (`app.ts`, `auth.ts`, `custom-fetch.ts`)** — Validate `X-CSRF-Token` against cookie + session `csrfSecret` on all cookie-authenticated mutations; allow `X-CSRF-Token` & `X-Demo-Passcode` in CORS.
4. **First-Party Auth Completeness (`authService.ts`, `auth.ts`, `emailService.ts`)** — Add `emailService.ts` adapter (Resend / SMTP / explicit unconfigured status), password strength checks, session revocation on reset, `/auth/change-password`, `/auth/sessions`, employee invite + `/auth/accept-invite`.
5. **TOTP MFA Enrolment & Challenge (`authService.ts`, `auth.ts`)** — Implement RFC 6238 TOTP enrolment (`otpauth://`), encrypted TOTP secret, hashed single-use recovery codes, verification challenge, admin MFA reset, and enforcement policy for privileged roles.
6. **Audit Hash Chain Integration (`auditService.ts`, `auditLogger.ts`, `routes/audit.ts`)** — Connect hash-chaining to audit persistence and expose `GET /api/audit-events/verify-chain` tamper check.

### Sprint 2 — Financial Integrity: Payroll & M-Pesa (CRITICAL)
1. **Eliminate M-Pesa Default Phone Substitution (`payroll.ts`, `mpesaService.ts`)** — Reject missing/invalid employee MSISDNs before payout with explicit exceptions; never default to `+254700000000`.
2. **Accurate Disbursement State Machine (`payroll.ts`, `mpesaService.ts`)** — Never mark run `disbursed` while items are `queued` or `failed`. Track `processing_disbursement`, `partially_disbursed`, `disbursement_failed`, `disbursed`.
3. **Daraja B2C Callbacks & Reconciliation (`payroll.ts`)** — Implement `/api/payroll/mpesa/callback`, `/api/payroll/mpesa/timeout`, `/api/payroll/runs/:runId/reconciliation`, and idempotent `/api/payroll/runs/:runId/retry-failed`.
4. **Effective-Date Statutory Selection & Historical Snapshots (`kenyaPayrollEngine.ts`, `payroll.ts`)** — Enforce `effectiveFrom <= periodDate <= effectiveTo`, reject future active schedules for older runs, and snapshot config on each payroll run.
5. **Expense Payment Confirmation (`expenses.ts`)** — Require Finance/Payroll confirmation with `paymentReference` + `paymentChannel` after prior `approved` status; validate receipt uploads via `assertSafeDocumentUpload`.

### Sprint 3 — Leave Ledger & Unified Enterprise Approvals
1. **Append-Only Leave Ledger Integration (`leaveLedgerService.ts`, `leave.ts`)** — Connect `GET /leave-balances`, leave submission (reservation), approval (deduction), and cancellation/rejection (reversal) to `peopleos_leave_ledger` / `peopleos_leave_balances` with integer hundredths precision and idempotency keys.
2. **Kenyan Legal Accuracy & Unit Fidelity (`leave.ts`, `leaveEngine.ts`)** — Preserve statutory floors (Annual 21 working days, Paternity 2 weeks / 14 calendar days, Maternity 3 months, Sick full/half pay flagged for review) with official `kenyalaw.org` source citations.
3. **Unified Approvals Engine (`routes/approvals.ts`, UI Approvals Inbox)** — Aggregate Leave, Payroll runs, Expenses, Attendance corrections, Onboarding/Offboarding, Offers, and AI proposals under role-scoped sequential workflows with separation of duties.

### Sprint 4 — Database Integrity, Multi-Tenant & Employee Lifecycle
1. **Attendance DB Employee Resolution & Concurrency (`attendance.ts`)** — Query `employeesTable` in DB mode (never `DEMO_EMPLOYEES_LIST`), reject duplicate open shifts atomically (`409 Conflict`).
2. **Employee Provisioning, Invitations & 360 Completion (`peopleos.ts`, `onboarding.ts`, `recruitment.ts`)** — Add employee invitation/activation, offer-to-employee conversion, effective-dated employment history, and cross-tenant negative security tests.
3. **Client Setup Onboarding Wizard (`/api/setup/*` + UI Wizard)** — 8-step readiness checklist & guided setup API/UI for Company, Departments, Work Schedules, Leave Policies, Payroll Rules, Users, Integrations, and Readiness Verification.

### Sprint 5 — Workforce Ops, AI/ML Verification, UX & Docs
1. **Audit UI Truthfulness, Role Labels, Settings vs Diagnostics** — Verify `HR_CASE_OFFICER_FULL` never leaks to UI, confirm Settings and Diagnostics have distinct controls, verify Workforce ERP / Agent Hub / ML maturity badges.
2. **Verify Python ML Engine & AI Governance** — Run and expand `services/ml-engine/tests/test_ml_engine.py`, verify feature assembly, RAG permission isolation, and human approval boundaries.
3. **Comprehensive Security, DB, E2E & Performance Verification** — Run all unit, DB migration, PGlite/Postgres integration, Python ML, Playwright E2E, production build, and bundle/startup verification, then generate complete Phase 26 acceptance documentation.
