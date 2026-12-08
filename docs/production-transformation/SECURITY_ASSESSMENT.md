# Rekker PeopleOS — Security Assessment & Threat Controls

## 1. Authentication & Password Hashing
- **Argon2id (`@node-rs/argon2`)**: OWASP-aligned parameters (`memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`, `outputLen: 32`) functioning consistently across Windows dev (Node 25) and Ubuntu CI/prod (Node 22). Automatic transparent rehash on login when legacy hashes fall below policy.
- **Sessions & CSRF**: `httpOnly` cookie sessions (`peopleos_sid`) backed by `peopleos_user_sessions` (SHA-256 token hash stored, never raw token). Timing-safe `verifyCsrfProtection` validates `X-CSRF-Token === peopleos_csrf === session.csrfSecret` on all cookie-authenticated mutations (`POST`/`PUT`/`PATCH`/`DELETE`).
- **TOTP MFA (RFC 6238)**: Encrypted secret enrollment (`pendingTotpSecretEncrypted` -> `totpSecretEncrypted`), single-use SHA-256 recovery codes, and session revocation on password change or admin MFA reset.

## 2. Authorization, Tenant Isolation & ODPC Privacy (Kenya Data Protection Act 2019)
- **Strict Tenant Scoping**: Every query, update, approval, and payroll disbursement filters on `organizationId` derived server-side (`ensureMembership`). Cross-tenant object IDs return `404` or `403`.
- **RBAC + Maker-Checker**:
  - Payroll run creators cannot self-approve in production (`isSoloApprovePermitted()` returns `false`).
  - Expense reimbursements require separate `finance_manager` / `payroll_officer` / `hr_admin` / `system_admin` authorization, prior approval, and verified `paymentReference` + `paymentChannel`.
  - Confidential HR case notes remain hidden from employees and non-officer roles.
  - AI high-impact proposals require distinct human reviewer approval (`403 REVIEWER_SEPARATION_VIOLATION` on self-approval).
- **Encryption at Rest & Masking**: Sensitive identifiers (KRA PIN, National ID, Bank Account, TOTP secret) use AES-256-GCM key ring (`enc:v2` with rotation support via `PEOPLEOS_ENCRYPTION_PREVIOUS_KEYS`) and ODPC masking (`maskKraPin`, `maskPhoneNumber`).
- **Upload Validation**: Expense receipts and HR documents pass `assertSafeDocumentUpload` (MIME allowlist, size limit, filename sanitization).

## 3. Immutable Audit Hash Chain
- Every security, payroll, leave ledger, workflow decision, and setup validation event writes to `auditEventsTable` AND `appendHashChainedAudit` (`peopleos_audit_log`) linking `prevHash -> SHA-256(prevHash | orgId | actorUserId | action | entityType | entityId | timestamp)`.
- Chain integrity is verifiable on demand via `GET /api/audit-events/verify-chain`.
