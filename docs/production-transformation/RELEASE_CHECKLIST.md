# Rekker PeopleOS — Release Checklist & Go-Live Signoff

## 1. Automated Verification Summary (Observed)
- **ESLint (`pnpm run lint`)**: Passed (exit 0)
- **Strict TypeScript (`pnpm run typecheck`)**: Passed across all workspace packages (`scripts`, `api-server`, `mockup-sandbox`, `peopleos`, plus shared libs)
- **Node.js API & Integration Suites (`pnpm run test`)**: **128 passed, 0 failed, 0 skipped** across **15 suites** (including PostgreSQL PGlite sequential execution of `0000`–`0009` migrations and `enterprise-transformation-sprint.test.ts`)
- **Python ML Engine (`services/ml-engine/.venv/Scripts/python.exe -m unittest discover -s services/ml-engine/tests -v`)**: **Ran 6 tests in 1.263s — OK**
- **Production Bundles (`pnpm run build`)**: Passed (`artifacts/api-server/dist/index.mjs` 4.4 MB, `artifacts/peopleos/dist/public/`, `artifacts/mockup-sandbox/dist/`)
- **Playwright Browser E2E (`pnpm run test:e2e`)**: **6 passed (19.5s)** across `payroll-workflow.spec.ts` and `leave-workflow.spec.ts`

## 2. Pre-Deployment Production Environment Checklist
- [ ] Set `NODE_ENV=production` and `PEOPLEOS_AUTH_MODE=clerk` (or `first_party` if explicitly permitted for standalone deployment)
- [ ] Provision managed PostgreSQL 15/16 and execute `0000_peopleos_base_core.sql` through `0009_enterprise_transformation.sql`
- [ ] Configure `PEOPLEOS_ENCRYPTION_KEY` (>=32 high-entropy chars), `PEOPLEOS_ALLOWED_ORIGINS` (exact HTTPS domains), and `PEOPLEOS_TRUST_PROXY`
- [ ] Configure `RESEND_API_KEY` or `EMAIL_WEBHOOK_URL` for transactional invitation/reset emails
- [ ] Supply live Safaricom Daraja B2C credentials (`MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_INITIATOR_NAME`, `MPESA_SECURITY_CREDENTIAL`, `MPESA_RESULT_URL`, `MPESA_TIMEOUT_URL`)
- [ ] Optionally supply `OPENAI_API_KEY` for neural Multi-Agent synthesis and verify `ML_SERVICE_URL`
- [ ] Run `GET /api/readyz` -> `"status": "ready"`, `GET /api/setup/status` -> 8 steps reviewed, and `GET /api/audit-events/verify-chain` -> `"valid": true`
