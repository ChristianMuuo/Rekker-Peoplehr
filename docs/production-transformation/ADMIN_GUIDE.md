# Rekker PeopleOS — Administrator & HR Operations Guide

## 1. Access Roles & Separation of Duties
Rekker PeopleOS enforces 15 distinct RBAC roles on the API server (`artifacts/api-server/src/lib/authorization.ts`):
- **`system_admin` / `hr_admin` / `hr_director`**: Full workspace setup, employee lifecycle, leave policy & ledger administration, audit verification.
- **`finance_manager` / `payroll_officer`**: Payroll verification, Maker-Checker signoff, expense reimbursement confirmation, M-Pesa reconciliation, GL journal export.
- **`department_manager` / `production_supervisor` / `warehouse_supervisor`**: Team leave & attendance approvals, shift relief assignment, expense pre-approval.
- **`hr_officer` / `recruiter`**: Hiring pipeline, structured interview scorecards, candidate-to-employee conversion, confidential HR case management.
- **`auditor` / `read_only_executive`**: Immutable audit trail export (`GET /api/audit-events/export.csv`), cryptographic chain verification (`GET /api/audit-events/verify-chain`), executive forecasts.

## 2. Managing Leave Policies, Calendars & Ledger Adjustments
- **Work Schedules & Public Holidays**: Configure working days and seed gazetted Kenya public holidays under **Settings** (`/settings`) so submitted leave days exclude non-working days and holidays.
- **Leave Ledger Adjustments**: Post opening balances, carry-forward credits, or corrections via `POST /api/leave/ledger/adjust` with a mandatory audit reason and unique `idempotencyKey`.

## 3. Unified Approvals Inbox (`/approvals`)
- Review pending Leave Requests, Expense Claims, Attendance Corrections, Recruitment Offers, and AI Proposals from one hub (`/api/approvals/inbox`).
- Expense payouts strictly require prior manager/HR approval, a Finance/Payroll/Admin role, and an explicit payment reference + channel (`mpesa_b2c`, `bank_eft`, `rtgs`, or `petty_cash`).

## 4. Recruitment to Active Employee Provisioning
- Converting a candidate via `POST /api/recruitment/candidates/:id/convert-to-employee` atomically creates the employee profile, position assignment, probation milestone, Employment Act §10 document placeholder, onboarding checklist, and optional user account invitation (`POST /api/auth/invite`).
