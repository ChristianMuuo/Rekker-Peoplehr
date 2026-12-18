# Rekker PeopleOS — Technical Audit: Executive Summary

## 1. Audit Scope & Objective
This audit establishes an objective baseline for Rekker PeopleOS as of Stage 0 (Audit & Stabilise). It inspects code structure, dependencies, security posture, database models, API authorization, and deployment readiness across all workspace packages.

---

## 2. Top 10 Identified Architectural & Operational Risks

| # | Risk Area | Severity | Description | Current Status / Remediation |
|---|---|---|---|---|
| 1 | **Decoupled Backend Hosting** | High | Frontend deployed on Vercel while backend Express API requires long-running container runtime. Without backend, Vercel SPA fell back with 404. | **Mitigated**: Resilient Vercel SPA fallback implemented in `custom-fetch.ts` and `App.tsx`; backend container deployment documented in ADR 0001. |
| 2 | **CI/CD Execution Triggers** | Medium | GitHub Actions CI was previously configured to only listen on `main` and `phase-1/**` branches, leaving feature/chore PRs unverified. | **Fixed**: `.github/workflows/ci.yml` expanded to trigger on all `chore/**`, `feat/**`, `fix/**`, and `phase-**` branches. |
| 3 | **Authentication Mode Isolation** | High | `PEOPLEOS_AUTH_MODE=demo` permits header-based authentication for rapid testing; if left active in production, could allow identity spoofing. | **Protected**: Fail-fast validation in `artifacts/api-server/src/config/env.ts` enforces Clerk in production and rejects startup if demo mode is enabled in `NODE_ENV=production`. |
| 4 | **Field-Level PII Encryption Key Management** | High | AES-256-GCM encryption key was defaulting to hardcoded dev fallback when `PEOPLEOS_ENCRYPTION_KEY` was absent. | **Protected**: Production environment validator crashes immediately on boot if `PEOPLEOS_ENCRYPTION_KEY` is under 32 characters or absent. |
| 5 | **Cross-Tenant Isolation** | High | Multi-tenant organization queries could leak records across organizations if `x-organization-id` header is spoofed. | **Protected**: Enforced in `peopleosAccess.ts` and verified by regression test `Security: Cross-Tenant Isolation`. |
| 6 | **Dual-Control Payroll Approvals** | High | Risk of single-officer payroll fraud where a payroll preparer approves their own disbursement run. | **Protected**: Maker-Checker enforcement in `artifacts/api-server/src/routes/payroll.ts` blocks self-approval with HTTP 403; verified by automated tests. |
| 7 | **Confidential HR Case Segregation** | High | Whistleblower and grievance cases could be accessed by general department managers or colleagues. | **Protected**: Sealed notes and restricted viewing logic implemented in `artifacts/api-server/src/routes/hrCases.ts` with dedicated audit logging. |
| 8 | **Driver Compliance & Road Safety** | High | Dispatching commercial fleet drivers with expired NTSA PSV licenses or medical certifications. | **Protected**: Automatic dispatch lockout in `driverComplianceService.ts` rejects shift assignments if compliance is expired. |
| 9 | **Predictive ML Data Sufficiency** | Medium | Attrition and staffing forecasting models running against tiny datasets could produce spurious, biased recommendations. | **Protected**: Explicit `INSUFFICIENT_DATA` thresholding (< 100 historical records) blocks ungrounded ML outputs; statistical baselines used until data matures. |
| 10 | **Kenya Statutory Tax Volatility** | Medium | Hardcoded tax percentages risk non-compliance when the Kenya Finance Act alters PAYE, NSSF, or SHA rates. | **Protected**: Date-versioned statutory schedule engine (`kenyaPayrollEngine.ts`) with source citations, author-independent verification gate (`STATUTORY_SCHEDULE_UNVERIFIED`), NITA/HELB support, and RFC-4180 return CSV drafts. |

---

## 3. Monorepo Health Scorecard & Hardening Additions (Specs 0–18 Pass)

- **Shared Governance Packages**: Added `@workspace/authz` (granular `resource:action` RBAC + SoD matrix + scope definitions) and `@workspace/metrics` (9 governed metrics with small-group privacy suppression and provenance tracking).
- **Tamper-Evident Audit Chain**: `auditService.ts` chains events via canonical SHA-256 `prevHash`/`hash` with live `GET /api/admin/audit/verify` integrity checks and `SENSITIVE_PII_ACCESS` read-logging.
- **Workforce ERP & Compliance Extensions**: Added Rekker Brands labour cost allocation (`Saffron Milan`, `Bio Saff`, `Cornells`, `PetCare`), OSHA 2007 incident register, editable Kenya 2026 gazetted holidays calendar, non-persisting leave conflict preview, casual >=75-day tenure alerts, and pre-run payroll integrity diagnostics.
- **Verification**: Full strict TypeScript check, Vite/esbuild bundle build, Playwright Chromium end-to-end UI verification, and automated `node:test` suites covering existing and Spec 1–12 behaviors.

