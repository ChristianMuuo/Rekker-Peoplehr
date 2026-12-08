# Rekker PeopleOS — Client Acceptance Tests (UAT Protocol)

| ID | Scenario | Expected Verification |
|---|---|---|
| UAT-01 | First-party login, MFA enrollment & CSRF mutation | Login succeeds via Argon2id; cookie mutation without matching `X-CSRF-Token` returns `403`. |
| UAT-02 | Leave request lifecycle & public holidays | Applying across a Kenyan public holiday excludes the holiday; approval moves pending -> used; cancellation reverses ledger entry. |
| UAT-03 | Admin leave ledger adjustment & idempotency | Duplicate request with same `idempotencyKey` returns `applied: false` without double-crediting. |
| UAT-04 | Payroll Maker-Checker & M-Pesa missing phone | Same user cannot approve own draft payroll run (`403`); employee missing valid `+254` phone fails payout explicitly (`[MISSING_PHONE]`) without marking run `disbursed`. |
| UAT-05 | Finance expense payment separation | Department Manager can approve expense claim (`200`), cannot mark reimbursed (`403`); Finance Manager fails without payment ref (`400`) and succeeds with valid ref (`200`). |
| UAT-06 | Duplicate clock-in rejection | Second clock-in while shift is open returns HTTP `409 DUPLICATE_ACTIVE_CLOCK_IN`. |
| UAT-07 | Candidate hire -> employee onboarding | Converting candidate creates employee, onboarding tasks, probation record, and user invite atomically. |
| UAT-08 | Cross-tenant isolation & confidential HR cases | Foreign `x-peopleos-org-id` returns `404` on target org items; plain employees cannot read HR investigator notes. |
| UAT-09 | Audit hash-chain integrity | `GET /api/audit-events/verify-chain` returns `valid: true` across recorded audit entries. |
| UAT-10 | Client readiness checklist | `GET /api/setup/status` returns 8 steps accurately reflecting missing external credentials vs completed config. |
