# Rekker PeopleOS — Client Configuration Guide

Use the interactive **Client Setup & Go-Live Readiness Checklist** under **Settings** (`/settings`) backed by `GET /api/setup/status`.

## Step-by-Step Onboarding Checklist (8 Stages)
1. **Company Profile & Retention (`company`)**: Set official entity name, confirm `Africa/Nairobi` (EAT / UTC+3) timezone, and configure ODPC audit retention (`>= 365` days; default `2555` days).
2. **Departments, Positions & Employees (`departments`)**: Define departments, budgeted reporting positions, and import/verify employees (validating `+254` mobile numbers, KRA PINs, and NSSF/SHIF identifiers).
3. **Work Schedules & Kenyan Public Holidays (`work_schedules`)**: Confirm standard working days (`Mon-Fri` or plant shift schedules) and seed gazetted Kenyan public holidays for the active year so leave deductions exclude public holidays automatically.
4. **Leave Policies & Entitlement Ledger (`leave_policies`)**: Configure leave types respecting Kenya Employment Act 2007 statutory floors (Annual >= 21 working days, Maternity >= 90 calendar days, Paternity >= 14 calendar days, Sick >= 14 days). Seed prior-year carry-forward or opening balances via `POST /api/leave/ledger/adjust`.
5. **Kenya Statutory Payroll & Bank Mapping (`statutory_payroll`)**: Publish effective-dated PAYE, NSSF Tier I/II, SHIF (`2.75%`, min KES 300), and Affordable Housing Levy (`1.5%` employee + `1.5%` employer) schedules with exact `effectiveFrom` / `effectiveTo` dates.
6. **User Provisioning, RBAC & MFA (`users_and_mfa`)**: Invite HR admins, Finance Maker-Checkers, managers, and employees via `POST /api/auth/invite`; enforce TOTP MFA (`requireAdminMfa: true`) for privileged users.
7. **External Integrations & Credentials (`integrations`)**: Supply environment credentials for:
   - Email (`RESEND_API_KEY` or `EMAIL_WEBHOOK_URL`)
   - Safaricom Daraja B2C (`MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_INITIATOR_NAME`, `MPESA_SECURITY_CREDENTIAL`, `MPESA_RESULT_URL`, `MPESA_TIMEOUT_URL`)
   - AI Copilot (`OPENAI_API_KEY`) & Python ML Engine (`ML_SERVICE_URL` or `.venv`)
8. **Audit Hash-Chain & Go-Live Verification (`go_live_readiness`)**: Confirm PostgreSQL migrations `0000`–`0009` applied, `GET /api/audit-events/verify-chain` returns `valid: true`, and `GET /api/readyz` reports `ready`.
