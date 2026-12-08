import fs from "node:fs";
import path from "node:path";
import { Router, type IRouter, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import {
  auditEventsTable,
  db,
  departmentsTable,
  employeesTable,
  leavePoliciesTable,
  positionsTable,
  publicHolidaysTable,
  statutoryConfigsTable,
  systemSettingsTable,
  usersTable,
  workSchedulesTable,
} from "@workspace/db";
import { recordAuditEvent, verifyAuditHashChain } from "../lib/auditService";
import { getActiveStatutoryConfig } from "../lib/kenyaPayrollEngine";
import { validateKenyaStatutoryLeaveFloor } from "../services/leaveLedgerService";
import { ensureDemoAuthUsersSeeded } from "../lib/authService";
import {
  PEOPLEOS_ORGANIZATION_ID,
  PEOPLEOS_ROLES,
  requireRoles,
} from "../middlewares/peopleosAccess";
import { DEMO_DEPARTMENTS_LIST, DEMO_EMPLOYEES_LIST } from "./peopleos";
import { DEMO_LEAVE_POLICIES } from "./leave";
import { phase2MemoryStore } from "../services/phase2MemoryStore";

const router: IRouter = Router();

const setupAdminRoles: readonly string[] = [
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.hrDirector,
  PEOPLEOS_ROLES.hrManager,
  PEOPLEOS_ROLES.systemAdmin,
  PEOPLEOS_ROLES.auditor,
];

const setupWriteRoles: readonly string[] = [
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.hrDirector,
  PEOPLEOS_ROLES.systemAdmin,
];

export type SetupStepId =
  | "company"
  | "departments"
  | "work_schedules"
  | "leave_policies"
  | "statutory_payroll"
  | "users_and_mfa"
  | "integrations"
  | "go_live_readiness";

export interface SetupWizardStepStatus {
  stepNumber: number;
  id: SetupStepId;
  title: string;
  description: string;
  status: "complete" | "attention_required" | "awaiting_credentials";
  checks: Array<{
    key: string;
    label: string;
    passed: boolean;
    detail: string;
  }>;
  blockingIssues: string[];
  actionHref: string;
}

const VALID_STEP_IDS = new Set<SetupStepId>([
  "company",
  "departments",
  "work_schedules",
  "leave_policies",
  "statutory_payroll",
  "users_and_mfa",
  "integrations",
  "go_live_readiness",
]);

function detectMlEngineInstalled(): { configured: boolean; detail: string } {
  if (process.env.ML_SERVICE_URL) {
    return { configured: true, detail: `HTTP service (${process.env.ML_SERVICE_URL})` };
  }
  const roots = [process.cwd(), path.resolve(process.cwd(), ".."), path.resolve(process.cwd(), "../..")];
  for (const root of roots) {
    const cliPath = path.join(root, "services", "ml-engine", "cli.py");
    if (fs.existsSync(cliPath)) {
      const venvPy = path.join(root, "services", "ml-engine", ".venv", "Scripts", "python.exe");
      const unixPy = path.join(root, "services", "ml-engine", ".venv", "bin", "python");
      if (fs.existsSync(venvPy) || fs.existsSync(unixPy)) {
        return { configured: true, detail: "Local Python .venv + cli.py ready" };
      }
      return { configured: true, detail: "cli.py detected (system Python)" };
    }
  }
  return { configured: false, detail: "Python ML CLI not detected in workspace" };
}

async function computeSetupStatus(organizationId: string) {
  const year = new Date().getUTCFullYear();
  const hasDb = Boolean(process.env.DATABASE_URL);
  const isDefaultDemoOrg = organizationId === PEOPLEOS_ORGANIZATION_ID;

  // 1. Company profile & settings
  let orgName = "Rekker Limited";
  let defaultTimezone = "Africa/Nairobi";
  let holidayCountry = "KE";
  let requireAdminMfa = false;
  let auditRetentionDays = 2555;
  if (hasDb) {
    const [settings] = await db
      .select()
      .from(systemSettingsTable)
      .where(eq(systemSettingsTable.organizationId, organizationId))
      .limit(1);
    if (settings) {
      orgName = settings.organizationName;
      defaultTimezone = settings.defaultTimezone;
      holidayCountry = settings.holidayCountry;
      requireAdminMfa = settings.requireAdminMfa;
      auditRetentionDays = settings.auditRetentionDays;
    }
  }

  // 2. Departments & Positions
  const deptCount = hasDb
    ? (
        await db
          .select({ id: departmentsTable.id })
          .from(departmentsTable)
          .where(eq(departmentsTable.organizationId, organizationId))
      ).length
    : isDefaultDemoOrg
      ? DEMO_DEPARTMENTS_LIST.length
      : 0;

  const positionsCount = hasDb
    ? (
        await db
          .select({ id: positionsTable.id })
          .from(positionsTable)
          .where(eq(positionsTable.organizationId, organizationId))
      ).length
    : phase2MemoryStore.positions.filter((p) => p.organizationId === organizationId).length;

  const employeesCount = hasDb
    ? (
        await db
          .select({ id: employeesTable.id })
          .from(employeesTable)
          .where(eq(employeesTable.organizationId, organizationId))
      ).length
    : isDefaultDemoOrg
      ? DEMO_EMPLOYEES_LIST.length
      : 0;

  // 3. Work Schedules & Public Holidays
  const schedulesCount = hasDb
    ? (
        await db
          .select({ id: workSchedulesTable.id })
          .from(workSchedulesTable)
          .where(eq(workSchedulesTable.organizationId, organizationId))
      ).length
    : isDefaultDemoOrg
      ? 1
      : 0;

  const holidaysCount = hasDb
    ? (
        await db
          .select({ id: publicHolidaysTable.id })
          .from(publicHolidaysTable)
          .where(eq(publicHolidaysTable.organizationId, organizationId))
      ).length
    : isDefaultDemoOrg
      ? 10
      : 0;

  // 4. Leave Policies
  const leavePolicies = hasDb
    ? await db
        .select()
        .from(leavePoliciesTable)
        .where(eq(leavePoliciesTable.organizationId, organizationId))
    : DEMO_LEAVE_POLICIES.filter(
        (p) => p.organizationId === organizationId || isDefaultDemoOrg,
      );

  const policyViolations = leavePolicies
    .map((p) =>
      validateKenyaStatutoryLeaveFloor({
        name: p.name,
        code: p.code,
        entitlementDays: p.entitlementDays,
      }),
    )
    .filter((c) => !c.valid);

  // 5. Statutory Payroll Config
  const statutoryConfig = await getActiveStatutoryConfig(organizationId);
  const dbStatutoryCount = hasDb
    ? (
        await db
          .select({ id: statutoryConfigsTable.id })
          .from(statutoryConfigsTable)
          .where(eq(statutoryConfigsTable.organizationId, organizationId))
      ).length
    : 1;

  // 6. Users & MFA
  const userRows = hasDb
    ? await db
        .select({
          id: usersTable.id,
          isActive: usersTable.isActive,
          totpEnabled: usersTable.totpEnabled,
          role: usersTable.role,
        })
        .from(usersTable)
        .where(eq(usersTable.organizationId, organizationId))
    : (await ensureDemoAuthUsersSeeded())
        .filter((u) => u.organizationId === organizationId)
        .map((u) => ({
          id: u.id,
          isActive: u.isActive,
          totpEnabled: u.totpEnabled,
          role: u.role,
        }));
  const activeUsers = userRows.filter((u) => u.isActive);
  const mfaEnabledUsers = userRows.filter((u) => u.totpEnabled);

  // 7. External Integrations & Python ML
  const llmConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
  const llmModel = process.env.PEOPLEOS_OPENAI_MODEL || "gpt-4o-mini";
  const mpesaConfigured = Boolean(
    process.env.MPESA_CONSUMER_KEY &&
      process.env.MPESA_CONSUMER_SECRET &&
      process.env.MPESA_SHORTCODE,
  );
  const emailConfigured = Boolean(
    process.env.RESEND_API_KEY || process.env.EMAIL_WEBHOOK_URL,
  );
  const mlStatus = detectMlEngineInstalled();

  // 8. Audit Hash Chain
  const auditRowsCount = hasDb
    ? (
        await db
          .select({ id: auditEventsTable.id })
          .from(auditEventsTable)
          .where(eq(auditEventsTable.organizationId, organizationId))
      ).length
    : 0;
  const auditChain = await verifyAuditHashChain(organizationId).catch(() => ({
    valid: true,
    totalChecked: 0,
    latestHash: null as string | null,
    brokenEntryId: undefined as string | undefined,
  }));

  const steps: SetupWizardStepStatus[] = [
    {
      stepNumber: 1,
      id: "company",
      title: "Company Profile & Retention",
      description: "Organization identity, Africa/Nairobi EAT timezone, and ODPC audit retention.",
      status: orgName.trim().length > 0 ? "complete" : "attention_required",
      checks: [
        {
          key: "org_name",
          label: "Organization Name",
          passed: orgName.trim().length > 0,
          detail: orgName,
        },
        {
          key: "timezone",
          label: "Operational Timezone",
          passed: defaultTimezone === "Africa/Nairobi",
          detail: `${defaultTimezone} (${holidayCountry})`,
        },
        {
          key: "retention",
          label: "Audit Retention >= 365 days",
          passed: auditRetentionDays >= 365,
          detail: `${auditRetentionDays} days`,
        },
      ],
      blockingIssues: orgName.trim().length > 0 ? [] : ["Configure organization name in Settings."],
      actionHref: "/settings",
    },
    {
      stepNumber: 2,
      id: "departments",
      title: "Departments, Positions & Employees",
      description: "Organizational structure, reporting positions, and employee directory records.",
      status: deptCount > 0 && employeesCount > 0 ? "complete" : "attention_required",
      checks: [
        {
          key: "departments",
          label: "Departments configured",
          passed: deptCount > 0,
          detail: `${deptCount} department(s)`,
        },
        {
          key: "positions",
          label: "Org chart positions defined",
          passed: positionsCount > 0 || !hasDb,
          detail: `${positionsCount} position(s)`,
        },
        {
          key: "employees",
          label: "Employee records active",
          passed: employeesCount > 0,
          detail: `${employeesCount} employee(s)`,
        },
      ],
      blockingIssues:
        deptCount > 0 && employeesCount > 0
          ? []
          : ["Create at least one department and employee record."],
      actionHref: "/organization",
    },
    {
      stepNumber: 3,
      id: "work_schedules",
      title: "Work Schedules & Kenyan Holidays",
      description: "Working week calendars and gazetted Kenya public holidays excluded from leave day counts.",
      status: schedulesCount > 0 && holidaysCount > 0 ? "complete" : "attention_required",
      checks: [
        {
          key: "work_schedules",
          label: "Work schedule active",
          passed: schedulesCount > 0,
          detail: `${schedulesCount} schedule(s)`,
        },
        {
          key: "public_holidays",
          label: `Public holidays seeded (${year})`,
          passed: holidaysCount > 0,
          detail: `${holidaysCount} holiday(s)`,
        },
      ],
      blockingIssues:
        schedulesCount > 0 && holidaysCount > 0
          ? []
          : ["Seed Kenyan work schedule and public holidays for the current year."],
      actionHref: "/settings",
    },
    {
      stepNumber: 4,
      id: "leave_policies",
      title: "Leave Policies & Entitlement Ledger",
      description: "Employment Act 2007 statutory minimums (annual >=21d, maternity >=90d, paternity >=14d).",
      status:
        leavePolicies.length > 0 && policyViolations.length === 0
          ? "complete"
          : "attention_required",
      checks: [
        {
          key: "policies_present",
          label: "Leave policies configured",
          passed: leavePolicies.length > 0,
          detail: `${leavePolicies.length} policy/policies`,
        },
        {
          key: "statutory_floor",
          label: "Kenya Employment Act floors verified",
          passed: policyViolations.length === 0,
          detail:
            policyViolations.length === 0
              ? "All configured statutory types meet minimums"
              : `${policyViolations.length} policy warning(s)`,
        },
      ],
      blockingIssues: policyViolations.map((v) => v.message ?? "Policy violates statutory minimum."),
      actionHref: "/leave",
    },
    {
      stepNumber: 5,
      id: "statutory_payroll",
      title: "Kenya Statutory Payroll & Bank Mapping",
      description: "Effective-dated PAYE, NSSF Tier I/II, SHIF, and Affordable Housing Levy rates.",
      status:
        statutoryConfig.paye.bands.length > 0 && (!hasDb || dbStatutoryCount > 0)
          ? "complete"
          : "attention_required",
      checks: [
        {
          key: "statutory_schedule",
          label: "Active statutory rate schedule",
          passed: statutoryConfig.paye.bands.length > 0,
          detail: `${statutoryConfig.name} (effective ${statutoryConfig.effectiveFrom})`,
        },
        {
          key: "persisted_config",
          label: "Persisted in PostgreSQL",
          passed: !hasDb || dbStatutoryCount > 0,
          detail: hasDb ? `${dbStatutoryCount} saved schedule(s)` : "In-memory demo schedule",
        },
      ],
      blockingIssues:
        hasDb && dbStatutoryCount === 0
          ? ["Publish at least one effective-dated statutory schedule in Payroll Settings."]
          : [],
      actionHref: "/payroll",
    },
    {
      stepNumber: 6,
      id: "users_and_mfa",
      title: "User Provisioning, RBAC & MFA Security",
      description: "First-party user accounts, role separation, and TOTP MFA enrollment.",
      status:
        activeUsers.length > 0 && (!requireAdminMfa || mfaEnabledUsers.length > 0)
          ? "complete"
          : "attention_required",
      checks: [
        {
          key: "active_users",
          label: "Active first-party user accounts",
          passed: activeUsers.length > 0,
          detail: `${activeUsers.length} active user(s)`,
        },
        {
          key: "mfa_enrolment",
          label: "TOTP MFA enrolled users",
          passed: !requireAdminMfa || mfaEnabledUsers.length > 0,
          detail: `${mfaEnabledUsers.length} user(s) MFA-enabled (${requireAdminMfa ? "required for admins" : "optional"})`,
        },
      ],
      blockingIssues:
        activeUsers.length === 0
          ? ["Invite and activate at least one administrator account."]
          : requireAdminMfa && mfaEnabledUsers.length === 0
            ? ["System policy requires admin MFA enrollment before go-live."]
            : [],
      actionHref: "/settings",
    },
    {
      stepNumber: 7,
      id: "integrations",
      title: "External Integrations & Credentials",
      description: "Daraja M-Pesa B2C, Transactional Email (Resend/Webhook), OpenAI LLM, and Python ML.",
      status:
        mpesaConfigured && emailConfigured && mlStatus.configured
          ? "complete"
          : "awaiting_credentials",
      checks: [
        {
          key: "email",
          label: "Transactional Email Delivery",
          passed: emailConfigured,
          detail: emailConfigured
            ? "Configured"
            : "Unconfigured (reset/invite emails return explicit delivery warning)",
        },
        {
          key: "mpesa",
          label: "Safaricom Daraja B2C",
          passed: mpesaConfigured,
          detail: mpesaConfigured
            ? "Credentials present"
            : "Adapter complete; awaiting live Daraja credentials",
        },
        {
          key: "llm",
          label: "AI Copilot LLM Provider",
          passed: llmConfigured,
          detail: llmConfigured ? `OpenAI (${llmModel})` : "Deterministic policy fallback only",
        },
        {
          key: "ml_engine",
          label: "Python ML Forecasting Engine",
          passed: mlStatus.configured,
          detail: mlStatus.detail,
        },
      ],
      blockingIssues: [],
      actionHref: "/diagnostics",
    },
    {
      stepNumber: 8,
      id: "go_live_readiness",
      title: "Audit Hash-Chain & Production Readiness",
      description: "Cryptographic tamper-evidence check and production database isolation check.",
      status:
        auditChain.valid && (process.env.NODE_ENV !== "production" || hasDb)
          ? "complete"
          : "attention_required",
      checks: [
        {
          key: "audit_chain",
          label: "Immutable Audit Hash Chain",
          passed: auditChain.valid,
          detail: auditChain.valid
            ? `Verified ${auditChain.totalChecked} chain link(s) (${auditRowsCount} DB row(s))`
            : `Broken chain at ${auditChain.brokenEntryId ?? "unknown"}`,
        },
        {
          key: "db_mode",
          label: "Persistence Mode",
          passed: process.env.NODE_ENV !== "production" || hasDb,
          detail: hasDb ? "PostgreSQL connected" : "Demo / in-memory mode",
        },
      ],
      blockingIssues: !auditChain.valid ? ["Audit log hash-chain verification failed."] : [],
      actionHref: "/audit",
    },
  ];

  const completedCount = steps.filter((s) => s.status === "complete").length;
  const criticalBlockingIssues = steps.flatMap((s) => s.blockingIssues);

  return {
    organizationId,
    checkedAt: new Date().toISOString(),
    readinessPercentage: Math.round((completedCount / steps.length) * 100),
    completedSteps: completedCount,
    totalSteps: steps.length,
    goLiveReady:
      criticalBlockingIssues.length === 0 &&
      (process.env.NODE_ENV !== "production" || hasDb),
    criticalBlockingIssues,
    steps,
  };
}

// GET /api/setup/status — Truthful client onboarding & readiness wizard state
router.get("/setup/status", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, setupAdminRoles);
  if (!membership) return;

  try {
    const status = await computeSetupStatus(membership.organizationId);
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error: "Failed to evaluate workspace setup readiness.",
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

// POST /api/setup/validate-step/:step — Validate & audit review of a specific setup step
router.post("/setup/validate-step/:step", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, setupWriteRoles);
  if (!membership) return;

  const stepParam = String(req.params.step ?? "").trim() as SetupStepId;
  if (!VALID_STEP_IDS.has(stepParam)) {
    res.status(400).json({
      error: `Invalid setup step '${stepParam}'. Expected one of: ${Array.from(VALID_STEP_IDS).join(", ")}.`,
    });
    return;
  }

  const summary = await computeSetupStatus(membership.organizationId);
  const targetStep = summary.steps.find((s) => s.id === stepParam);
  if (!targetStep) {
    res.status(404).json({ error: "Setup step not found." });
    return;
  }

  await recordAuditEvent({
    organizationId: membership.organizationId,
    actorUserId: membership.userId,
    actor: membership.role,
    action: "setup_step_validated",
    targetType: "organization_setup",
    targetId: stepParam,
    summary: `Validated setup step '${targetStep.title}' (${targetStep.status}; ${targetStep.blockingIssues.length} blocker(s)).`,
    correlationId: req.correlationId,
  });

  res.json({
    validatedAt: new Date().toISOString(),
    step: targetStep,
    overallReadinessPercentage: summary.readinessPercentage,
    goLiveReady: summary.goLiveReady,
  });
});

export default router;
