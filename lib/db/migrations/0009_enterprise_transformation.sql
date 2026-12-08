-- 0009_enterprise_transformation.sql
-- Additive hardening for MFA recovery codes, account invitations, statutory config snapshots,
-- Daraja B2C callback tracking, verified expense payments, unified approval decisions, and notification delivery state.

ALTER TABLE peopleos_users
  ADD COLUMN IF NOT EXISTS pending_totp_secret_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS recovery_code_hashes_json TEXT,
  ADD COLUMN IF NOT EXISTS invite_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS peopleos_users_invite_token_idx
  ON peopleos_users (invite_token_hash);

ALTER TABLE peopleos_payroll_runs
  ADD COLUMN IF NOT EXISTS statutory_config_id TEXT,
  ADD COLUMN IF NOT EXISTS statutory_config_name TEXT,
  ADD COLUMN IF NOT EXISTS statutory_config_snapshot_json TEXT,
  ADD COLUMN IF NOT EXISTS disbursed_at TIMESTAMPTZ;

ALTER TABLE peopleos_payroll_disbursements
  ADD COLUMN IF NOT EXISTS originator_conversation_id TEXT,
  ADD COLUMN IF NOT EXISTS conversation_id TEXT,
  ADD COLUMN IF NOT EXISTS callback_result_code TEXT,
  ADD COLUMN IF NOT EXISTS callback_result_desc TEXT,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS peopleos_disb_conv_id_idx
  ON peopleos_payroll_disbursements (conversation_id);
CREATE INDEX IF NOT EXISTS peopleos_disb_orig_conv_id_idx
  ON peopleos_payroll_disbursements (originator_conversation_id);

ALTER TABLE peopleos_expenses
  ADD COLUMN IF NOT EXISTS payment_reference TEXT,
  ADD COLUMN IF NOT EXISTS payment_channel TEXT,
  ADD COLUMN IF NOT EXISTS paid_by_user_id TEXT,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS receipt_attachment_json TEXT;

ALTER TABLE peopleos_notifications
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'in_app',
  ADD COLUMN IF NOT EXISTS delivery_status TEXT NOT NULL DEFAULT 'delivered',
  ADD COLUMN IF NOT EXISTS external_message_id TEXT,
  ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_error TEXT;

CREATE TABLE IF NOT EXISTS peopleos_workflow_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id TEXT NOT NULL REFERENCES peopleos_organizations(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  decision TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  delegated_to_user_id TEXT,
  comment TEXT,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS peopleos_wf_decisions_org_entity_idx
  ON peopleos_workflow_decisions (organization_id, category, entity_id);
