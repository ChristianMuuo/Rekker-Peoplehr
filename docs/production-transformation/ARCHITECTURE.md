# Rekker PeopleOS — Enterprise Architecture

## 1. System Topology

```
[ React 19 + Vite SPA (artifacts/peopleos) ]
       │ HTTPS + CORS + X-CSRF-Token + X-Correlation-Id
       ▼
[ Express 5 API Server (artifacts/api-server/dist/index.mjs) ]
   ├── Auth & Security: @node-rs/argon2, Clerk / First-Party Cookie Sessions, TOTP MFA, RBAC, AES-256-GCM Key Ring
   ├── Business Modules: Core HR, Leave Ledger, Unified Approvals, Payroll Engine, Expenses, Attendance, Recruitment, Setup Wizard
   ├── Integrations: M-Pesa Daraja B2C Adapter, Resend/Webhook Email Adapter, Multi-Agent LLM Orchestrator
   ├── Governance: Immutable Hash-Chained Audit Log (peopleos_audit_log + peopleos_audit_events)
   ├── PostgreSQL + Drizzle ORM (lib/db: migrations 0000..0009)
   └── Python ML Engine (services/ml-engine: XGBoost, Ridge, IsolationForest, TF-IDF)
```

## 2. Package Layout
- `artifacts/peopleos` — React 19 SPA preserving Rekker Crimson (`#C71D1D`) branding, TanStack Query, explicit network error handling (`custom-fetch.ts`), Unified Approvals inbox, Workspace Setup Checklist, and Diagnostics.
- `artifacts/api-server` — Express 5 server compiled with `build.mjs` into `dist/index.mjs` (`@node-rs/*` externalized for native NAPI bindings on Linux & Windows).
- `lib/db` — Shared PostgreSQL connection pool and Drizzle schema files (`peopleos.ts`, `phase2CoreHr.ts`, `hrOperations.ts`, `phase4WorkforceErp.ts`, `phase5AiGovernance.ts`, `productionCore.ts`, `rekkerTrade.ts`) with idempotent sequential SQL migrations `0000_peopleos_base_core.sql` through `0009_enterprise_transformation.sql`.
- `lib/api-spec`, `lib/api-zod`, `lib/api-client-react` — Contract-first OpenAPI specification, generated Zod schemas, and React Query hooks.
- `services/ml-engine` — Python scikit-learn / XGBoost engine invoked via HTTP (`ML_SERVICE_URL`) or `.venv` CLI (`mlBridge.ts`).

## 3. Product Readiness Matrix (Truthful Status)

| Module | Status | Notes |
|---|---|---|
| First-Party Auth, Argon2id, Sessions & TOTP MFA | Production Ready | Cross-platform `@node-rs/argon2`, CSRF verification, rate limiting, session revocation. |
| Role-Based Access Control & ODPC Masking | Production Ready | Server-enforced 15-role matrix (`authorization.ts`), tenant isolation, AES-256-GCM PII encryption. |
| Leave Engine, Calendars & Append-Only Ledger | Production Ready | Hundredths precision, idempotent balance reservations/deductions/reversals, Kenya public holidays. |
| Unified Approvals & Finance Controls | Production Ready | Single cross-module inbox (`/api/approvals/inbox`), separation of duties on expense payouts. |
| Attendance Clock-In/Out & Corrections | Production Ready | DB-backed employee resolution, duplicate active clock-in `409` rejection, Nairobi timezone. |
| Kenyan Statutory Payroll & Historical Snapshots | Production Ready | Effective-dated PAYE/NSSF/SHIF/AHL engine (`kenyaPayrollEngine.ts`), Maker-Checker enforced, balanced GL journal. |
| Audit Hash Chain & Verification | Production Ready | SHA-256 `prevHash -> hash` chaining integrated into `recordAuditEvent` + `/api/audit-events/verify-chain`. |
| Client Setup & Readiness Wizard | Production Ready | 8-step live workspace evaluation (`/api/setup/status`) and audited step validation. |
| Recruitment Conversion & Onboarding | Operational with Limitations | Candidate-to-employee conversion triggers task generation and account invite; email delivery depends on SMTP/Resend credentials. |
| Safaricom M-Pesa B2C Disbursements | Configured / Awaiting Credentials | MSISDN validation, callback/timeout receivers, retry-failed & reconciliation complete; live Daraja credentials required for production payouts. |
| Transactional Email (Invites & Password Reset) | Configured / Awaiting Credentials | Resend / Webhook adapter implemented (`emailService.ts`); requires `RESEND_API_KEY` or `EMAIL_WEBHOOK_URL` in production. |
| Multi-Agent AI Hub (OpenAI) | Configured / Awaiting Credentials | RBAC-scoped RAG + prompt sanitization complete; uses deterministic fallback when `OPENAI_API_KEY` is unset. |
| Python ML Forecasting & Anomaly Engine | Operational with Limitations | 8 models verified via `.venv` CLI; live predictions depend on historical tenant cohort size (`INSUFFICIENT_DATA` guard when sparse). |
| Workforce ERP & Rekker Trade Modules | Preview | Backed by domain schemas and routes; full field hardware & live e-commerce sync await external integration rollout. |
