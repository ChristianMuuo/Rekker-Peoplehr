# Rekker PeopleOS — Kenya Data Protection Act 2019 Compliance Pack

**Status**: Technical Controls Implemented; Legal Sign-off Required by Counsel / DPO before Production Go-Live.

---

## 1. Regulatory Scope & Legal Basis
- **Statute**: Kenya Data Protection Act, 2019 (DPA 2019) & ODPC Data Protection (General) Regulations.
- **Employment Statutes**: Kenya Employment Act, 2007 (Section 10 particulars, Section 37 casual-to-term service thresholds, Sections 28–30 leave entitlements), Occupational Safety and Health Act (OSHA 2007), and Work Injury Benefits Act (WIBA).
- **Oversight**: Office of the Data Protection Commissioner (ODPC) registration required for Rekker Limited as a Data Controller and Employer prior to live workforce onboarding.

---

## 2. Technical Safeguards Implemented in Code

### A. Encryption & Blind Indexing (`artifacts/api-server/src/lib/security.ts`)
- **AES-256-GCM Envelope Encryption**: Applied to statutory IDs and sensitive personal fields (`nationalId`, `kraPin`, `nssfNo`, `shaNo`, bank details, emergency contact JSON) with explicit key versioning (`PEOPLEOS_ENCRYPTION_KEY_ID`, `PEOPLEOS_ENCRYPTION_PREVIOUS_KEYS`) supporting zero-downtime key rotation.
- **Keyed HMAC-SHA256 Blind Indexes (`computeBlindIndex`)**: Enables deterministic duplicate detection (e.g., pre-payroll duplicate KRA PIN & National ID checks in `GET /api/payroll/runs/:runId/integrity-check`) without decrypting plaintext PII into memory. Uses dedicated `PEOPLEOS_BLIND_INDEX_KEY`.

### B. Data Minimization & ODPC Masking
- **API Response Masking**: `maskKraPin()`, `maskNationalId()`, `maskPhoneNumber()` ensure directory and profile views mask sensitive identifiers unless strictly permitted (`employees:read_sensitive`).
- **Confidential Case Firewall (`hrCases.ts`)**: Whistleblowing, grievance, and disciplinary investigation notes (`confidentialNotes`, `assignedInvestigatorUserId`) are redacted (`null`) from non-investigator views and inaccessible (`HTTP 403`) to unrelated line managers.
- **OSH Safety Privacy (`brandsOsh.ts`, `metrics.ts`)**: Employee callers can view only OSH incidents they self-reported; aggregate safety/attrition metrics enforce `minimumGroupSize` suppression so small teams cannot be re-identified.

### C. Section 41 Accountability — Tamper-Evident Audit & PII Read Logging
- **SHA-256 Hash Chain (`auditService.ts`)**: Every audit event links deterministically to `prevHash` via canonical JSON hashing (`computeAuditEventHash`) verified through `GET /api/admin/audit/verify`.
- **Sensitive PII Access Ledger (`recordSensitiveAccess`)**: Reading unmasked/statutory fields on `GET /api/employees/:employeeId/profile-360` emits an immutable `SENSITIVE_PII_ACCESS` audit event inspectable at `GET /api/admin/sensitive-access` and `/audit`.
- **Delegation Accountability**: Any leave decision executed under a temporary manager delegation stamps `onBehalfOf` on the audit chain.

---

## 3. Data Subject Rights & Retention Schedule (Counsel Review Checklist)

| Category | Storage Location | Minimum Statutory Retention | Erasure / Anonymization Rule |
|---|---|---|---|
| **Payroll & Tax Records (PAYE, P9, NSSF, SHA, NITA)** | `payroll_runs`, `payroll_items`, `payroll_disbursements` | **7 Years** (Tax Procedures Act / Employment Act) | Cannot be purged on employee exit; legal retention hold overrides erasure requests during statutory window. |
| **OSHA / WIBA Workplace Incident Records** | OSH Incident Register | **5–7 Years** (OSHA 2007 / WIBA) | Restricted to Safety/HR officers; retain anonymized safety statistics after closure. |
| **Employee Master & Section 10 Particulars** | `employees`, `employee_assignments` | **5–7 Years post-termination** | Effective-dated history preserved without overwriting; purge non-statutory emergency/personal notes on expiry. |
| **Confidential HR Grievance Cases** | `hr_cases` | **5 Years post-closure** | Firewall isolated; strip reporter identifiers if retained solely for aggregate fairness analytics (`minGroupSize >= 5`). |
| **Immutable Security & Sensitive Access Logs** | `audit_events`, `sensitive_access_log` | **7 Years** | Append-only; contains masked/redacted summaries only (never raw PINs, bearer tokens, or ciphertext keys). |

---

## 4. Sub-Processor & Cross-Border Transfer Register (Draft for DPO)
1. **Application & Database Hosting**: Region configurable by deployment; verify Kenya DPA s.48 adequacy / Standard Contractual Clauses if hosted outside Kenya.
2. **Clerk Authentication (`CLERK_SECRET_KEY`)**: Stores login identity, session metadata, and MFA posture; never stores salary or KRA statutory numbers.
3. **Safaricom Daraja M-Pesa (`MPESA_*`)**: Domestic Kenyan payment processor (Kenya-hosted); receives masked payout instruction only after dual-control sign-off.
4. **OpenAI API (Optional `OPENAI_API_KEY`)**: Only receives governed, aggregated metric outputs and redacted tool summaries; **PII fields (KRA PIN, National ID, bank account, health/disciplinary records) are explicitly excluded**.
