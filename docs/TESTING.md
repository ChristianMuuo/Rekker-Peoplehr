# Testing & Quality Assurance (`TESTING.md`)

## Automated Checks
```bash
pnpm run lint        # ESLint on core TypeScript modules
pnpm run typecheck   # Strict TypeScript check across all 9 workspace packages
pnpm run test        # Node.js test runner across all suites in @workspace/api-server
pnpm run build       # Production bundle builds (api-server, peopleos, mockup-sandbox)
pnpm run test:e2e    # Playwright end-to-end browser verification suite
```

### Python ML Engine Tests
```bash
services/ml-engine/.venv/Scripts/python.exe -m unittest discover -s services/ml-engine/tests -v
```

## Key Test Suites (`artifacts/api-server/tests/`)
- `enterprise-transformation-sprint.test.ts` — Leave ledger idempotency & RBAC, Kenya statutory references, unified `/api/approvals/inbox` & finance payment-proof enforcement, attendance duplicate clock-in `409`, 8-step `/api/setup/status` readiness wizard, cross-tenant negative isolation, and M-Pesa missing-phone rejection.
- `leave-engine.test.ts` — Deterministic `LeaveAdvisor` outcomes, Kenya statutory defaults, end-to-end `apply -> recommend -> approve -> balance deducted -> audit -> cancel` lifecycle, rejection non-deduction, and atomic rollback on audit failure.
- `leave-db-integration.test.ts` — Real PostgreSQL (`@electric-sql/pglite`) sequential execution of ALL migrations (`0000`–`0009`), ledger idempotency constraints, SQL transaction rollback, `@node-rs/argon2` Argon2id login/logout session cookies, and `leaveAdmin` endpoints.
- `leave-calendar.test.ts` — Monthly leave calendar, KDPA 2019 peer/manager privacy redaction, and working-day preview.
- `payroll.test.ts`, `enterprise-hrms.test.ts`, `phase6-production-hardening.test.ts` — Effective-dated PAYE/NSSF/SHIF/AHL calculations, historical config snapshotting, maker-checker payroll controls, HR case isolation, and ML feature lineage.
- `phase4-workforce-erp.test.ts` — Shift conflict detection, leave conflict blocking, and competency validation.
- `stage1-authorization-audit.test.ts`, `phase1-security.test.ts`, `peopleos-upgrades.test.ts` — RBAC matrix, cross-tenant isolation, AES-256-GCM key rotation, CSRF enforcement, and audit hash chain integrity.
