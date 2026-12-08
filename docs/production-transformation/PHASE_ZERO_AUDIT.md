# Phase Zero: Rekker PeopleOS — Production Readiness Audit

**Branch:** `feat/rekker-production-transformation`  
**Audit date:** 2026-11-29  
**Node.js version on dev:** v25.2.1 | **CI target:** Node.js 22  
**pnpm workspace packages:** api-server, peopleos, mockup-sandbox, db, api-client-react, api-zod, api-spec, scripts

---

## 1. Architecture Overview (Confirmed)

```
Rekker-Peoplehr/
├── artifacts/
│   ├── api-server/        # Node.js 22 + Express 5 API server (TypeScript/ESM)
│   ├── peopleos/          # React 19 + Vite frontend SPA
│   └── mockup-sandbox/    # Isolated component preview
├── lib/
│   ├── api-client-react/  # Fallback store + React Query hooks
│   ├── api-zod/           # OpenAPI Zod validators
│   └── db/                # Drizzle ORM schema + 8 migrations
├── services/
│   └── ml-engine/         # Python 3.12/3.14 FastAPI/HTTP service
├── .github/workflows/     # 1 CI workflow: peopleos-ci.yml
└── docs/                  # Architecture docs (partially outdated)
```

### Database Migrations (8 total)
| File | Description |
|------|-------------|
| 0001_enterprise_hrms.sql | Base tables: organizations, employees, departments |
| 0002_peopleos_enterprise_upgrades.sql | Leave requests, payroll runs/items |
| 0003_phase1_enterprise_foundation.sql | Recruitment, onboarding, performance |
| 0004_phase2_core_enterprise_hr.sql | HR cases, assets, learning, attendance |
| 0005_phase4_erp_workforce_operations.sql | Workforce ERP, drivers, shifts |
| 0006_phase5_ai_governance.sql | AI governance, ML models, agent audit |
| 0007_phase6_enterprise_hardening.sql | Payroll disbursements, statutory configs |
| 0008_production_core.sql | RBAC, auth sessions, leave ledger, notifications |

---

## 2. CONFIRMED DEFECTS

### 2.1 🔴 CRITICAL: Argon2 CI Failure (ERR_INVALID_ARG_TYPE)

**File:** `artifacts/api-server/src/lib/authService.ts:5-6`
```typescript
const argon2Async = promisify(crypto.argon2); // ← BREAKS on Node.js 22 ≤ 22.13.x
```

**Root cause:** `crypto.argon2()` was added to Node.js built-in `crypto` module in v21.7.0 / v22.14.0+. GitHub Actions `node-version: "22"` uses Ubuntu's LTS release which is v22.x below that threshold. `crypto.argon2` is `undefined`, and `promisify(undefined)` throws `ERR_INVALID_ARG_TYPE`.

**Confirmed:** Local v25.2.1 has `typeof crypto.argon2 === "function"`. CI v22 does not.

**Impact:** ALL test suites fail in CI. Production and frontend builds are skipped. Zero CI confidence.

**Fix:** Replace with `@node-rs/argon2` (Rust-backed, Node.js 18+ compatible) or `argon2` npm package. Update CI to `node-version: "22.14"` as backup.

---

### 2.2 🔴 CRITICAL: M-Pesa — Default Phone Number Substitution

**File:** `artifacts/api-server/src/routes/payroll.ts` (DEMO_COMPENSATION_BY_EMP section)  
**Symptom:** When a demo employee has no phone number, payout continues with a placeholder/demo phone.

**Risk:** A live employee with a missing phone could receive salary at a default number, constituting a financial integrity violation.

**Fix:** Validate phone before every payout; throw structured error if missing.

---

### 2.3 🔴 CRITICAL: Payroll Disbursement Status Mismatch

**File:** `artifacts/api-server/src/routes/payroll.ts` — POST `/api/payroll/runs/:runId/disburse-mpesa`  
**Symptom:** Payroll run can be marked `disbursed` even when individual employee payments remain `queued` or `failed`.

**Risk:** Finance sees "Disbursed" status while employees have not received salary. Regulatory non-compliance.

**Fix:** Only mark run `disbursed` after all individual payment records are confirmed `successful` or explicitly recorded `failed` with individual retry tracking.

---

### 2.4 🔴 CRITICAL: Static/Demo Data in Production-Bound Payroll

**File:** `artifacts/api-server/src/routes/payroll.ts`  
`DEMO_COMPENSATION_BY_EMP` is hardcoded in the route file. When DATABASE_URL is missing, every payroll run uses these hardcoded salary profiles instead of real employee compensation data.

**Risk:** Demo data could substitute for real employee records if `DATABASE_URL` is not set in a production deployment.

---

### 2.5 🔴 HIGH: Statutory Config Effective-Date Selection

**File:** `artifacts/api-server/src/lib/kenyaPayrollEngine.ts`  
`getActiveStatutoryConfig()` selects configs marked `isActive=true`. When a future config is pre-activated (e.g., next year's NSSF rates), it may be selected for the current payroll period even though it shouldn't be.

**Fix:** Select config where `effectiveFrom <= payrollPeriodStart AND (effectiveTo IS NULL OR effectiveTo >= payrollPeriodEnd)`.

---

### 2.6 🔴 HIGH: Leave Balances Not Backed by Ledger

**Current state:** Migration 0008 creates `peopleos_leave_ledger` and `peopleos_leave_balances` tables. However, the `leave.ts` route still calculates available balance by counting approved leave requests rather than reading the authoritative ledger.

**Risk:** Any manual adjustment, correction, carry-forward or accrual event not reflected in a request is invisible in the balance.

---

### 2.7 🟠 HIGH: First-Party Password Reset — No Email Delivery

**File:** `artifacts/api-server/src/routes/auth.ts`  
Password reset token is generated and stored but no email is sent (logs `[DEV LOG]` to console only).

**Fix:** Implement email adapter with SendGrid/Resend/SMTP; fail visibly if provider is not configured.

---

### 2.8 🟠 HIGH: MFA Fields Exist But Enrolment Workflow Incomplete

**Files:** `artifacts/api-server/src/routes/auth.ts`, `lib/db/src/schema/productionCore.ts`  
`totp_secret_encrypted` and `totp_enabled` fields exist in schema. No `/api/auth/mfa/enrol` or `/api/auth/mfa/verify` endpoints verified as fully functional.

---

### 2.9 🟠 HIGH: CSRF Enforcement Unverified

**File:** `artifacts/api-server/src/middlewares/peopleosAccess.ts`  
CSRF secret is generated and stored in session. `generateCsrfSecret()` exists. No middleware enforcing the double-submit CSRF check on state-changing requests was confirmed in the route middleware chain.

---

### 2.10 🟠 HIGH: Attendance Module Uses DEMO_EMPLOYEES_LIST

**File:** `artifacts/api-server/src/routes/attendance.ts`  
When `DATABASE_URL` is not set, attendance uses `DEMO_EMPLOYEES_LIST` from peopleos.ts rather than PostgreSQL employees. Clock-in validation and duplicate-check use in-memory demo state.

---

### 2.11 🟠 HIGH: Expense "Mark Paid" is a Status Update Only

**File:** `artifacts/api-server/src/routes/expenses.ts`  
The mark-paid action changes the status field without recording a payment reference, payment date, or linking to a confirmed transaction. No finance workflow enforces that actual reimbursement occurred.

---

### 2.12 🟠 HIGH: Approvals Inbox Not Unified

**Current state:** Leave, payroll, and AI proposals each have their own approval endpoints. There is no single `/api/approvals` unified workflow engine that covers expenses, compensation changes, recruitment offers, attendance corrections, etc.

---

### 2.13 🟡 MEDIUM: Approval Inbox Shows Hardcoded Demo Approvals

**File:** `artifacts/api-server/src/routes/peopleos.ts` — GET `/api/ai/approvals`  
Returns static demo approval items regardless of real database state.

---

### 2.14 🟡 MEDIUM: Payroll P9A Report — Hardcoded Format

**File:** `artifacts/api-server/src/routes/payroll.ts`  
P9A generation uses demo compensation data. No real employee statutory records or employment history are sourced from database.

---

### 2.15 🟡 MEDIUM: HR Case Officer Role Label Leaks to UI

**Symptom (reported):** Internal label `HR_CASE_OFFICER_FULL` visible in UI.  
**File:** `artifacts/api-server/src/lib/roleDisplayMap.ts` and frontend display paths.

---

### 2.16 🟡 MEDIUM: Workforce ERP / Agent Hub / ML — Preview Mislabelled

**Status post-last-sprint:** Badge and sidebar updated in `fix/credibility-final-cleanup`. Now correctly labelled as Preview/Concept. However, underlying functionality (actual agent tool calls, real ML inference from trained models) is still not connected to live data.

---

### 2.17 🟡 MEDIUM: Audit Hash Chain Not Verified on Write

**File:** `artifacts/api-server/src/lib/auditLogger.ts`  
Hash is computed and stored. Chain verification (reading prev_hash and validating continuity) is not enforced at write time — a gap in the tamper-evidence model.

---

### 2.18 🟡 MEDIUM: Employee Onboarding — No Account Invitation Journey

**File:** `artifacts/api-server/src/routes/onboarding.ts`  
Onboarding tasks exist as records. Creating an employee does not trigger a secure email invitation with activation link.

---

### 2.19 🟡 MEDIUM: Python ML Engine — Model Registry Not Verified

**File:** `services/ml-engine/ml_core/engine.py`  
Model classes are registered. Whether sklearn/XGBoost models are actually trained and produce real inference (vs. returning synthetic scores) requires runtime validation.

---

### 2.20 🟡 MEDIUM: Recruitment Module — Offer to Employee Conversion Not Implemented

**File:** `artifacts/api-server/src/routes/recruitment.ts`  
Candidates can reach offer stage. No endpoint converts an accepted offer into an employee record creation + onboarding trigger.

---

### 2.21 🟡 MEDIUM: Performance/Learning Modules — UI Only

**Files:** `artifacts/peopleos/src/pages/PerformancePage.tsx`, `LearningPage.tsx`  
Frontend pages exist. Backend routes exist in `performance.ts` and `learning.ts` but deep persistence (review cycles, goal tracking, completion records) uses in-memory demo store.

---

### 2.22 🟡 MEDIUM: Settings and Diagnostics — Same Page (Reported)

**Confirmed:** Both routes render similar diagnostics content without distinct settings configuration forms.

---

### 2.23 🟡 MEDIUM: Paternity Leave — 10 Days vs 14 Days

**Reported:** Demo shows 10 days. Kenya Employment Act 2007, Section 29(3) provides for 2 weeks (14 days) paternity leave.

**File:** Fallback store leave policy config.

---

### 2.24 🟡 MEDIUM: `noindex` / Access Control on Public Deployment

**Reported:** Public Vercel deployment has Rekker branding with no password gate or search engine exclusion.

**Status:** `VITE_DEMO_PASSCODE` gate was added in last sprint. Need to verify `noindex` meta tag is present in production HTML.

---

### 2.25 🟡 MEDIUM: CI — Python ML Tests Target Wrong Python Version

**File:** `.github/workflows/peopleos-ci.yml`  
CI uses `python-version: "3.12"` but `services/ml-engine/__pycache__` contains `cpython-314` artifacts, indicating local dev used Python 3.14.

---

### 2.26 🟢 LOW: Trade Module — Hardcoded March 2026 Dates

**Decision (prior sprint):** Trade dates left as-is since `trade.ts` manages a separate `rekker.co.ke` concern. These should be made dynamic in a future sprint.

---

### 2.27 🟢 LOW: DB Schema Default `"2026-03"` for ERP Period

**File:** `lib/db/src/schema/phase4WorkforceErp.ts`  
Hardcoded default period string. Requires a Drizzle migration to change.

---

### 2.28 🟢 LOW: Documentation Inconsistencies

**Files:** `DEPLOYMENT.md`, `docs/PRODUCTION_READINESS.md`  
Claims features are production-ready that have known defects. Must be updated after each sprint.

---

## 3. WORKING FUNCTIONALITY (Confirmed)

| Module | Status | Evidence |
|--------|--------|---------|
| Kenya Payroll Engine (calculation logic) | ✅ Working | 119/119 tests pass |
| Leave request submit/approve/reject flow | ✅ Working | API tests pass |
| M-Pesa SANDBOX simulation | ✅ Working | Test confirms sandbox mode |
| PII encryption (AES-256-GCM) | ✅ Working | Round-trip tests pass |
| Argon2id password hash/verify (Node 25) | ✅ Working locally | ❌ Fails on Node 22 CI |
| RBAC role middleware | ✅ Working | RBAC boundary tests pass |
| Multi-agent orchestrator (rule-based) | ✅ Working | 10 specialists confirmed |
| Audit log write | ✅ Working | Events recorded |
| Leave calendar | ✅ Working | Calendar API tests pass |
| Recruitment pipeline CRUD | ✅ Working | Route tests pass |
| Employee attendance CRUD | ⚠️ Demo only | Uses DEMO_EMPLOYEES_LIST |
| Expenses submit/approve | ⚠️ Partial | Mark-paid is status-only |
| Payroll run disburse | ⚠️ Partial | Status mismatch risk |
| Leave ledger | ⚠️ Tables exist | Not connected to balance calc |
| MFA enrolment | ⚠️ Schema only | Endpoints unverified |
| Password reset email | ❌ Dev log only | No email provider |
| Unified approvals engine | ❌ Not built | Per-module only |
| Employee invitation / account activation | ❌ Not built | No invitation flow |
| Offer-to-employee conversion | ❌ Not built | Recruitment stops at offer |

---

## 4. SECURITY RISK ASSESSMENT

| Risk | Severity | Status |
|------|----------|--------|
| Argon2 on correct Node version | CRITICAL | ❌ Broken on CI |
| CSRF enforcement on mutations | HIGH | ⚠️ Unverified |
| MFA for privileged users | HIGH | ⚠️ Incomplete |
| Tenant isolation (org_id from JWT) | HIGH | ✅ Middleware enforced |
| PII encryption | HIGH | ✅ Working |
| Session expiry / revocation | MEDIUM | ✅ Implemented |
| Password brute-force protection | MEDIUM | ✅ Lockout implemented |
| M-Pesa default phone substitution | CRITICAL | ❌ Present |
| Audit chain continuity | MEDIUM | ⚠️ Not enforced at write |
| File upload MIME validation | MEDIUM | ⚠️ Partial |

---

## 5. DATABASE RISK ASSESSMENT

| Risk | Severity | Status |
|------|----------|--------|
| Leave ledger not connected to balance | HIGH | ❌ Connected to request count |
| Payroll run status before all payments confirmed | HIGH | ❌ Race condition |
| Demo compensation as fallback | HIGH | ❌ Silently substituted |
| Migrations tested on empty DB only | MEDIUM | ⚠️ Not tested on existing data |
| Cross-tenant isolation in queries | HIGH | ✅ org_id scoped in middleware |
| Historical statutory config preservation | MEDIUM | ⚠️ Run doesn't snapshot config |

---

## 6. TEST COVERAGE GAPS

| Area | Current Coverage | Required |
|------|-----------------|---------|
| Argon2 on Node 22 | ❌ Broken | Full password lifecycle |
| CSRF enforcement | ❌ No test | Cross-site request forgery attempts |
| Tenant isolation | ⚠️ Partial | Full cross-org negative tests |
| Payroll disbursement status lifecycle | ❌ None | Full payment state machine |
| Leave ledger postings | ❌ None | Accrual, deduction, reversal |
| MFA enrolment/challenge | ❌ None | Full TOTP flow |
| Employee invitation/activation | ❌ None | Full onboarding journey |
| Performance/Learning persistence | ❌ None | Review cycles, goal tracking |
| Expense payment confirmation | ❌ None | Finance reconciliation flow |

---

## 7. INTEGRATION GAPS

| Integration | Status | Required Action |
|-------------|--------|----------------|
| Safaricom Daraja (B2C) | ⚠️ Sandbox only | Result/timeout callbacks, reconciliation |
| Email provider | ❌ Dev-log only | SendGrid/Resend/SMTP adapter |
| SMS provider | ❌ Not wired | Twilio/Africa's Talking adapter |
| WhatsApp Business | ❌ Not built | Out of scope for Sprint 1-4 |
| AI Provider (OpenAI) | ⚠️ Optional | Config detection working |
| ML HTTP service | ⚠️ Available | Inference validation needed |
| Cloud document storage | ❌ DB-stored only | S3/GCS adapter needed |

---

## 8. IMMEDIATE ACTION PRIORITIES

### Sprint 1 (This session — Critical)
1. ✅ Fix `crypto.argon2` → `@node-rs/argon2` (CI blocker)
2. Update CI `node-version` to `"22.14"` as belt-and-suspenders
3. Fix M-Pesa default phone substitution
4. Fix payroll run status lifecycle (payment state machine)
5. Add CSRF enforcement middleware
6. Connect leave balance to ledger
7. Add `noindex` meta tag

### Sprint 2
1. Employee invitation/activation journey
2. Client setup wizard (org configuration)
3. Unified approvals engine foundation
4. Statutory config effective-date selection fix

### Sprint 3-8
See IMPLEMENTATION_PLAN.md

---

*Audit performed by: Engineering Agent*  
*Review required by: Technical Lead, Security Officer, Payroll Compliance Reviewer*
