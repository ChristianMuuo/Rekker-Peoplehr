-- 0000_peopleos_base_core.sql: Idempotent Core Schema Bootstrap
-- Ensures sequential execution of 0000..0009 succeeds on a clean empty PostgreSQL database
-- while safely skipping tables already provisioned via Drizzle push.
-- Note: gen_random_uuid() is built into PostgreSQL 13+ natively (no pgcrypto extension required).

CREATE TABLE IF NOT EXISTS "peopleos_organizations" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "default_timezone" text NOT NULL DEFAULT 'Africa/Nairobi',
  "is_demo" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "peopleos_departments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "code" text NOT NULL,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "location" text NOT NULL,
  "manager_employee_id" uuid,
  "budgeted_positions" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "peopleos_departments_org_code_uq"
  ON "peopleos_departments" ("organization_id", "code");

CREATE TABLE IF NOT EXISTS "peopleos_employees" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "employee_number" text NOT NULL,
  "first_name" text NOT NULL,
  "last_name" text NOT NULL,
  "preferred_name" text,
  "work_email" text NOT NULL,
  "personal_email" text,
  "phone" text,
  "contact_preferences_json" text,
  "national_id" text,
  "kra_pin" text,
  "nssf_no" text,
  "sha_no" text,
  "job_title" text NOT NULL,
  "department_id" uuid NOT NULL REFERENCES "peopleos_departments"("id") ON DELETE RESTRICT,
  "position_id" uuid,
  "manager_id" uuid,
  "hr_representative_user_id" text,
  "location" text NOT NULL,
  "timezone" text NOT NULL DEFAULT 'Africa/Nairobi',
  "employment_type" text NOT NULL,
  "employee_category" text DEFAULT 'staff',
  "status" text NOT NULL DEFAULT 'active',
  "base_salary" integer NOT NULL DEFAULT 0,
  "allowances" integer NOT NULL DEFAULT 0,
  "start_date" date NOT NULL,
  "contract_start_date" date,
  "probation_end_date" date,
  "contract_end_date" date,
  "emergency_contact_json" text,
  "skills_json" text,
  "qualifications_json" text,
  "certifications_json" text,
  "work_experience_json" text,
  "is_demo" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "peopleos_employees_org_number_uq"
  ON "peopleos_employees" ("organization_id", "employee_number");
CREATE UNIQUE INDEX IF NOT EXISTS "peopleos_employees_org_email_uq"
  ON "peopleos_employees" ("organization_id", "work_email");
CREATE INDEX IF NOT EXISTS "peopleos_employees_org_department_idx"
  ON "peopleos_employees" ("organization_id", "department_id");
CREATE INDEX IF NOT EXISTS "peopleos_employees_org_status_idx"
  ON "peopleos_employees" ("organization_id", "status");

CREATE TABLE IF NOT EXISTS "peopleos_memberships" (
  "user_id" text NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "role" text NOT NULL,
  "employee_id" uuid REFERENCES "peopleos_employees"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "organization_id")
);
CREATE INDEX IF NOT EXISTS "peopleos_memberships_org_role_idx"
  ON "peopleos_memberships" ("organization_id", "role");

CREATE TABLE IF NOT EXISTS "peopleos_leave_policies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "code" text NOT NULL,
  "name" text NOT NULL,
  "entitlement_days" integer NOT NULL DEFAULT 0,
  "accrual_method" text NOT NULL DEFAULT 'annual',
  "active" boolean NOT NULL DEFAULT true,
  "created_by_user_id" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "peopleos_leave_policy_org_code_uq"
  ON "peopleos_leave_policies" ("organization_id", "code");
CREATE INDEX IF NOT EXISTS "peopleos_leave_policy_org_active_idx"
  ON "peopleos_leave_policies" ("organization_id", "active");

CREATE TABLE IF NOT EXISTS "peopleos_leave_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "employee_id" uuid NOT NULL REFERENCES "peopleos_employees"("id") ON DELETE RESTRICT,
  "leave_type" text NOT NULL,
  "start_date" date NOT NULL,
  "end_date" date NOT NULL,
  "days" integer NOT NULL,
  "reason" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "created_by_user_id" text,
  "approver_user_id" text,
  "decision_comment" text,
  "submitted_at" timestamptz NOT NULL DEFAULT now(),
  "decided_at" timestamptz,
  "is_demo" boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS "peopleos_leave_org_status_idx"
  ON "peopleos_leave_requests" ("organization_id", "status");
CREATE INDEX IF NOT EXISTS "peopleos_leave_org_employee_idx"
  ON "peopleos_leave_requests" ("organization_id", "employee_id");

CREATE TABLE IF NOT EXISTS "peopleos_audit_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "actor_user_id" text,
  "actor" text NOT NULL,
  "action" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" text NOT NULL,
  "summary" text NOT NULL,
  "occurred_at" timestamptz NOT NULL DEFAULT now(),
  "is_demo" boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS "peopleos_audit_org_time_idx"
  ON "peopleos_audit_events" ("organization_id", "occurred_at");

CREATE TABLE IF NOT EXISTS "peopleos_job_requisitions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "department_id" uuid NOT NULL REFERENCES "peopleos_departments"("id") ON DELETE RESTRICT,
  "position_id" uuid,
  "title" text NOT NULL,
  "location" text NOT NULL,
  "employment_type" text NOT NULL,
  "status" text NOT NULL DEFAULT 'published',
  "min_salary" integer NOT NULL DEFAULT 0,
  "max_salary" integer NOT NULL DEFAULT 0,
  "openings" integer NOT NULL DEFAULT 1,
  "description" text NOT NULL,
  "requirements_json" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "peopleos_reqs_org_status_idx"
  ON "peopleos_job_requisitions" ("organization_id", "status");

CREATE TABLE IF NOT EXISTS "peopleos_candidates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "requisition_id" uuid NOT NULL REFERENCES "peopleos_job_requisitions"("id") ON DELETE CASCADE,
  "full_name" text NOT NULL,
  "email" text NOT NULL,
  "phone" text,
  "stage" text NOT NULL DEFAULT 'applied',
  "experience_years" integer NOT NULL DEFAULT 0,
  "match_score" integer NOT NULL DEFAULT 0,
  "skills_summary" text,
  "resume_url" text,
  "notes" text,
  "converted_employee_id" uuid,
  "converted_at" timestamptz,
  "offer_details_json" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "peopleos_candidates_org_stage_idx"
  ON "peopleos_candidates" ("organization_id", "stage");

CREATE TABLE IF NOT EXISTS "peopleos_attendance_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "employee_id" uuid NOT NULL REFERENCES "peopleos_employees"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "shift" text NOT NULL,
  "clock_in" text,
  "clock_out" text,
  "status" text NOT NULL DEFAULT 'on_time',
  "overtime_hours" integer NOT NULL DEFAULT 0,
  "anomaly_flag" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "peopleos_att_org_date_idx"
  ON "peopleos_attendance_records" ("organization_id", "date");

CREATE TABLE IF NOT EXISTS "peopleos_payroll_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "period" text NOT NULL,
  "total_gross" integer NOT NULL DEFAULT 0,
  "total_net" integer NOT NULL DEFAULT 0,
  "total_paye" integer NOT NULL DEFAULT 0,
  "total_nssf" integer NOT NULL DEFAULT 0,
  "total_sha" integer NOT NULL DEFAULT 0,
  "total_housing_levy" integer NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT 'draft',
  "created_by_user_id" text,
  "approved_by_user_id" text,
  "approved_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "peopleos_payroll_runs_org_period_uq"
  ON "peopleos_payroll_runs" ("organization_id", "period");

CREATE TABLE IF NOT EXISTS "peopleos_payroll_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "payroll_run_id" uuid NOT NULL REFERENCES "peopleos_payroll_runs"("id") ON DELETE CASCADE,
  "employee_id" uuid NOT NULL REFERENCES "peopleos_employees"("id") ON DELETE CASCADE,
  "base_salary" integer NOT NULL,
  "allowances" integer NOT NULL DEFAULT 0,
  "overtime_pay" integer NOT NULL DEFAULT 0,
  "gross_pay" integer NOT NULL,
  "nssf_tier1" integer NOT NULL,
  "nssf_tier2" integer NOT NULL,
  "total_nssf" integer NOT NULL,
  "sha" integer NOT NULL,
  "housing_levy" integer NOT NULL,
  "taxable_pay" integer NOT NULL,
  "net_paye" integer NOT NULL,
  "total_deductions" integer NOT NULL,
  "net_pay" integer NOT NULL
);
CREATE INDEX IF NOT EXISTS "peopleos_payroll_items_run_idx"
  ON "peopleos_payroll_items" ("payroll_run_id");
CREATE INDEX IF NOT EXISTS "peopleos_payroll_items_emp_idx"
  ON "peopleos_payroll_items" ("employee_id");

CREATE TABLE IF NOT EXISTS "peopleos_goals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "employee_id" uuid NOT NULL REFERENCES "peopleos_employees"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "category" text NOT NULL,
  "target_date" date NOT NULL,
  "progress" integer NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT 'in_progress',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "peopleos_goals_org_employee_idx"
  ON "peopleos_goals" ("organization_id", "employee_id");

CREATE TABLE IF NOT EXISTS "peopleos_courses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "category" text NOT NULL,
  "duration_hours" integer NOT NULL,
  "provider" text NOT NULL,
  "status" text NOT NULL DEFAULT 'mandatory',
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "peopleos_documents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "employee_id" uuid REFERENCES "peopleos_employees"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "category" text NOT NULL,
  "file_url" text,
  "file_size" text,
  "mime_type" text,
  "checksum_sha256" text,
  "uploaded_by_user_id" text,
  "expiry_date" date,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "peopleos_docs_org_employee_idx"
  ON "peopleos_documents" ("organization_id", "employee_id");

CREATE TABLE IF NOT EXISTS "peopleos_ai_conversations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL,
  "agent_role" text NOT NULL,
  "messages_json" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "peopleos_ai_conv_org_user_idx"
  ON "peopleos_ai_conversations" ("organization_id", "user_id");

CREATE TABLE IF NOT EXISTS "peopleos_policies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL REFERENCES "peopleos_organizations"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "category" text NOT NULL,
  "content" text NOT NULL,
  "source_document" text NOT NULL,
  "keywords" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "peopleos_policies_org_cat_idx"
  ON "peopleos_policies" ("organization_id", "category");
