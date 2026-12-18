# Rekker PeopleOS — Prompts & Specifications (0–18) Status Index

This index documents the honest implementation status of the Base Pack (Specs 0–11) and Extension Pack (Specs 12–18) across the Rekker PeopleOS monorepo as of the current verification pass.

## Status Legend

- **Implemented and tested**: Real backend endpoints, UI screens/controls, and automated `node:test` coverage verified locally.
- **Awaiting credentials**: Adapter interface and sandbox/fail-closed guards implemented; live external connection requires organization API keys, shortcodes, or production Postgres/Clerk secrets.
- **Partial**: Core workflow/API implemented with foundational UI; advanced automation/external queue or secondary enterprise workflows remain scoped for future phases.

---

## Base Pack (Specs 0–11)

| Spec | Domain | Status | Key Modules, Routes & Tests | Notes / Honest Boundaries |
|---|---|---|---|---|
| **0** | Audit & Stabilise | **Implemented and tested** | `docs/audit/*`, `server.ts`, `GET /health`, `GET /api/readyz`, `npm run typecheck`, `npm run test` | Port 3000 unified server & health probes verified. |
| **1** | Authorization, Audit & Security | **Implemented and tested** | `@workspace/authz`, `authorization.ts`, `auditService.ts`, `delegationService.ts`, `GET /api/auth/permissions`, `GET/POST /api/me/delegations`, `GET /api/admin/access-report`, `GET /api/admin/audit/verify`, `GET /api/admin/sensitive-access`, `spec1-authz-audit.test.ts` | Multi-hop reporting tree, SHA-256 audit hash-chain verify, AES-256-GCM + HMAC blind indexes, SoD matrix, frontend `Can`/`useCan` + 403/unlinked banner. External Clerk MFA requires live `CLERK_SECRET_KEY`. |
| **2** | Org Model, Employee 360 & Imports | **Implemented and tested** | `brandAndOshService.ts`, `csvImportService.ts`, `orgPositionsService.ts`, `peopleos.ts`, `brandsOsh.ts`, `WorkforceErpPage.tsx`, `phase2-core-hr.test.ts`, `spec7-brands-osh-metrics.test.ts` | Rekker Brands registry (`Saffron Milan`, `Bio Saff`, `Cornells`, `PetCare`), RFC-4180 CSV preview/commit, Section 10 completeness, multi-view org chart. |
| **3** | Workflow Engine, Leave & Attendance | **Implemented and tested** | `workCalendarService.ts`, `leave.ts`, `LeaveCoverageAndCalendarPanel.tsx`, `phase2-core-hr.test.ts`, `spec3-leave-holidays.test.ts` | Kenya 2026 gazetted holidays CRUD, non-persisting `POST /api/leave/requests/preview`, `am`/`pm` half-days, minimum-cover overlap checks, delegation `onBehalfOf` approval logging. |
| **4** | Payroll v2 (Kenya Statutory) | **Implemented and tested** | `kenyaPayrollEngine.ts`, `payroll.ts`, `rfc4180Csv.ts`, `PayrollPage.tsx`, `payroll.test.ts`, `spec4-payroll-v2-integrity.test.ts` | Effective-dated statutory configs with source URLs, author-independent verify gate (`409 STATUTORY_SCHEDULE_UNVERIFIED` on unverified runs), NITA KES 50/emp (`6130`/`2250`), HELB optional deduction, RFC-4180 CSV return drafts (`# UNVERIFIED PORTAL FORMAT`). |
| **5** | Self-Service PWA, Notifications & Docs | **Partial** | `SelfServicePage.tsx`, `public/manifest.webmanifest` | Self-service profile, leave, attendance corrections, delegations UI, and unlinked employee banner active. SMS/WhatsApp adapters remain **Awaiting credentials**. |
| **6** | People Lifecycle & Casual Alerts | **Implemented and tested** | `hrCases.ts`, `recruitment.ts`, `GET /api/employees/casual-alerts`, `ReportsPage.tsx`, `phase6-production-hardening.test.ts`, `spec3-leave-holidays.test.ts` | Confidential HR case firewall, casual >=75-day Section 37 alert thresholds, recruitment & onboarding checklists. |
| **7** | Operations Workforce & OSH Safety | **Implemented and tested** | `driverComplianceService.ts`, `brandAndOshService.ts`, `brandsOsh.ts`, `WorkforceErpPage.tsx`, `phase4-workforce-erp.test.ts`, `spec7-brands-osh-metrics.test.ts` | Driver dispatch license lockout, exact KES brand labour cost allocation, restricted OSH incident register (OSHA 2007). |
| **8** | Integration Layer & Discovery | **Awaiting credentials** | `mpesaService.ts`, `docs/integrations/discovery.md`, `.env.example` | Daraja M-Pesa B2C sandbox, Biometric webhook secret (`BIOMETRIC_SYNC_SECRET`), KRA eTIMS variables defined; KRA/NSSF/SHA remain file exports. |
| **9** | Governed Metrics & Multi-Agent Copilot | **Implemented and tested** | `@workspace/metrics`, `metrics.ts`, `ai/supervisor.ts`, `ReportsPage.tsx`, `multi-agent.test.ts`, `phase5-ai-governance.test.ts`, `spec7-brands-osh-metrics.test.ts` | 9 governed metric definitions with permission gating, provenance (`metricIds`, `asOf`, `rowCount`, `sourceMode`), and `minimumGroupSize` small-group suppression. OpenAI synthesis requires `OPENAI_API_KEY`. |
| **10** | Machine Learning (Data-Gated) | **Partial / Awaiting ML Runtime** | `services/ml-engine/`, `mlFeatureAssembly.ts`, `phase5-ai-governance.test.ts` | Feature assembly strips PII & enforces minimum data thresholds (`INSUFFICIENT_DATA`). FastAPI ML engine runs as optional sidecar (`PEOPLEOS_ML_URL`). |
| **11** | Hardening & DPA Launch Pack | **Implemented and tested** | `docs/compliance/data-protection-pack.md`, `security.ts`, `phase1-security.test.ts`, `phase6-production-hardening.test.ts` | ODPC masking, AES-256-GCM + HMAC blind indexes, DPA 2019 documentation pack, security headers, CORS allowlist, and rate limiting. |

---

## Extension Pack (Specs 12–18)

| Spec | Domain | Status | Key Modules, Routes & Tests | Notes / Honest Boundaries |
|---|---|---|---|---|
| **12** | Payroll Integrity & Segregation of Duties | **Implemented and tested** | `GET /api/payroll/runs/:runId/integrity-check`, `GET /api/admin/access-report`, `PayrollPage.tsx`, `SettingsPage`, `spec4-payroll-v2-integrity.test.ts`, `spec1-authz-audit.test.ts` | Detects former employees paid, negative net pay, duplicate KRA PIN/National ID blind indexes, unverified statutory schedules, and conflicting SoD pairs. |
| **13** | Frontline Kiosk / SMS / USSD | **Awaiting credentials** | `.env.example`, `docs/integrations/discovery.md` | Adapter contracts documented; requires Africa's Talking shortcode / WhatsApp Business API credentials. |
| **14** | Manager Hub & People Experience | **Partial** | `SelfServicePage.tsx`, `App.tsx`, `LeaveCoverageAndCalendarPanel.tsx` | Leave overlap preview, coverage stats, manager delegations, and self-service operational. |
| **15** | Planning, Scenarios & Brand Costing | **Partial** | `brandAndOshService.ts`, `brandsOsh.ts` | Exact reconciled brand labour allocation (`Saffron Milan`, `Bio Saff`, `Cornells`, `PetCare`) implemented; multi-year budget approval cycles scoped for future release. |
| **16** | Compliance Calendar & Access Governance | **Implemented and tested** | `workCalendarService.ts`, `GET /api/employees/casual-alerts`, `GET /api/admin/access-report` | Kenya gazetted holidays calendar, casual 90-day alert warnings, and access/SoD governance report. |
| **17** | Configurability & OpenAPI Contracts | **Implemented and tested** | `lib/api-zod`, `lib/api-client-react`, `kenyaPayrollEngine.ts` | Shared OpenAPI Zod schemas and versioned statutory rule schedules. |
| **18** | Experience Polish & Grounded Digest | **Partial** | `ReportsPage.tsx`, `PayrollPage.tsx`, `WorkforceErpPage.tsx`, `AuditPage` | Unified governed metrics cards, hash-chain audit diagnostics, and mobile-responsive Rekker Crimson (`#C71D1D`) design system. |
