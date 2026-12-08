# Rekker PeopleOS — Disaster Recovery & Incident Response

## 1. Backup & Recovery Targets
- **Database**: Automated daily PostgreSQL snapshots + continuous WAL archiving (`pg_dump` / managed Postgres PITR). Every financial, payroll, and leave ledger state is stored atomically inside PostgreSQL transactions.
- **Recovery Point Objective (RPO)**: <= 5 minutes with WAL archiving.
- **Recovery Time Objective (RTO)**: <= 60 minutes on standby compute + container redeploy.

## 2. Database Restoration Procedure
1. Provision clean PostgreSQL 15/16 instance and restore latest snapshot (`pg_restore`).
2. Verify sequential schema baseline up through `0009_enterprise_transformation.sql`.
3. Set `PEOPLEOS_ENCRYPTION_KEY` (and `PEOPLEOS_ENCRYPTION_PREVIOUS_KEYS` if rotating keys) before starting Node.js so PII and TOTP secrets decrypt cleanly.
4. Run `GET /api/readyz` and `GET /api/audit-events/verify-chain` (authenticated admin) to confirm database health and zero hash-chain tampering after restore.

## 3. Compromised Secret / Incident Runbook
- **Encryption Key Rotation**: Add a new `PEOPLEOS_ENCRYPTION_KEY_ID` + `PEOPLEOS_ENCRYPTION_KEY`, move the old key into `PEOPLEOS_ENCRYPTION_PREVIOUS_KEYS=k1=<old_secret>`, deploy, and re-encrypt records without downtime.
- **Session Revocation**: On account compromise, administrators revoke sessions via `POST /api/auth/sessions/revoke` or trigger password reset / MFA reset (`POST /api/auth/mfa/admin-reset`).
- **Failed M-Pesa Batch**: Never manually mark queued payouts disbursed; inspect `GET /api/payroll/runs/:runId/reconciliation`, verify Daraja portal statement, and execute `POST /api/payroll/runs/:runId/retry-failed` only for confirmed failed references.
