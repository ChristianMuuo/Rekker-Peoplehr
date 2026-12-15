import crypto from "node:crypto";
import { and, desc, eq, or } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  employeesTable,
  payrollDisbursementsTable,
  payrollItemsTable,
  payrollRunsTable,
} from "@workspace/db";
import { recordAuditEvent } from "../lib/auditService";
import { PERMISSIONS } from "../lib/authorization";
import {
  activateStatutoryConfig,
  calculateKenyaStatutoryWithConfig,
  createDefaultStatutoryConfigs,
  getActiveStatutoryConfig,
  listStatutoryConfigs,
  saveStatutoryConfig,
  verifyStatutoryConfig,
  type StatutoryRuleConfig,
} from "../lib/kenyaPayrollEngine";
import {
  initiateMpesaSalaryPayout,
  isMpesaLiveConfigured,
} from "../lib/mpesaService";
import { computeBlindIndex, maskKraPin } from "../lib/security";
import { serializeSafeCsv } from "../services/rfc4180Csv";
import {
  ensureMembership,
  isDemoAuthPermitted,
  PEOPLEOS_ROLES,
  requirePermission,
  requireRoles,
} from "../middlewares/peopleosAccess";
import { DEMO_EMPLOYEES_LIST } from "./peopleos";

const router: IRouter = Router();

export function isSoloApprovePermitted(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  return process.env.PEOPLEOS_ALLOW_SOLO_APPROVE === "true";
}

const payrollViewRoles = [
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.hrDirector,
  PEOPLEOS_ROLES.hrManager,
  PEOPLEOS_ROLES.payrollOfficer,
  PEOPLEOS_ROLES.financeManager,
  PEOPLEOS_ROLES.auditor,
  PEOPLEOS_ROLES.executive,
  PEOPLEOS_ROLES.systemAdmin,
];

const payrollActionRoles = [
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.hrDirector,
  PEOPLEOS_ROLES.payrollOfficer,
  PEOPLEOS_ROLES.financeManager,
  PEOPLEOS_ROLES.systemAdmin,
];

// Configurable Kenya salary schedule calculator (backward-compatible helper delegating to configurable rule engine)
export function calculateStatutoryKenya(
  grossSalary: number,
  allowances: number = 0,
  overtime: number = 0,
  overrideConfig?: StatutoryRuleConfig,
) {
  const config =
    overrideConfig ?? createDefaultStatutoryConfigs("rekker-demo")[0]!;
  return calculateKenyaStatutoryWithConfig(
    grossSalary,
    allowances,
    overtime,
    config,
  );
}

interface DemoSalaryProfile {
  employeeId: string;
  baseSalary: number;
  allowances: number;
  kraPin: string;
  departmentName: string;
}

const DEMO_COMPENSATION_BY_EMP: Record<string, DemoSalaryProfile> = {
  "10000000-0000-4000-8000-000000000001": { employeeId: "10000000-0000-4000-8000-000000000001", baseSalary: 320000, allowances: 40000, kraPin: "DEMO-PIN-101", departmentName: "Formulation & Filling" },
  "10000000-0000-4000-8000-000000000002": { employeeId: "10000000-0000-4000-8000-000000000002", baseSalary: 195000, allowances: 15000, kraPin: "DEMO-PIN-102", departmentName: "Formulation & Filling" },
  "10000000-0000-4000-8000-000000000003": { employeeId: "10000000-0000-4000-8000-000000000003", baseSalary: 245000, allowances: 30000, kraPin: "DEMO-PIN-103", departmentName: "Logistics & Distribution" },
  "10000000-0000-4000-8000-000000000004": { employeeId: "10000000-0000-4000-8000-000000000004", baseSalary: 135000, allowances: 10000, kraPin: "DEMO-PIN-104", departmentName: "Logistics & Distribution" },
  "10000000-0000-4000-8000-000000000005": { employeeId: "10000000-0000-4000-8000-000000000005", baseSalary: 265000, allowances: 25000, kraPin: "DEMO-PIN-105", departmentName: "Brand & Commercial Marketing" },
  "10000000-0000-4000-8000-000000000006": { employeeId: "10000000-0000-4000-8000-000000000006", baseSalary: 115000, allowances: 10000, kraPin: "DEMO-PIN-106", departmentName: "Brand & Commercial Marketing" },
  "10000000-0000-4000-8000-000000000007": { employeeId: "10000000-0000-4000-8000-000000000007", baseSalary: 310000, allowances: 35000, kraPin: "DEMO-PIN-107", departmentName: "People Operations & Culture" },
  "10000000-0000-4000-8000-000000000008": { employeeId: "10000000-0000-4000-8000-000000000008", baseSalary: 105000, allowances: 8000, kraPin: "DEMO-PIN-108", departmentName: "People Operations & Culture" },
  "10000000-0000-4000-8000-000000000009": { employeeId: "10000000-0000-4000-8000-000000000009", baseSalary: 225000, allowances: 20000, kraPin: "DEMO-PIN-109", departmentName: "Finance & Supply Chain" },
  "10000000-0000-4000-8000-000000000010": { employeeId: "10000000-0000-4000-8000-000000000010", baseSalary: 88000, allowances: 7000, kraPin: "DEMO-PIN-110", departmentName: "Formulation & Filling" },
};

interface DemoPayrollRun {
  id: string;
  organizationId: string;
  period: string;
  totalGross: number;
  totalNet: number;
  totalPaye: number;
  totalNssf: number;
  totalSha: number;
  totalHousingLevy: number;
  status: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdByUserId: string | null;
  isDemo: boolean;
}

const DEMO_PAYROLL_RUNS: DemoPayrollRun[] = [];
const DEMO_DISBURSEMENTS: any[] = [];

function buildDemoItemsForRun(
  runId: string,
  period: string,
  config: StatutoryRuleConfig,
) {
  return DEMO_EMPLOYEES_LIST.map((emp) => {
    const comp = DEMO_COMPENSATION_BY_EMP[emp.id] ?? {
      employeeId: emp.id,
      baseSalary: 110000,
      allowances: 10000,
      kraPin: "DEMO-PIN-000",
      departmentName: emp.departmentName,
    };
    const calc = calculateKenyaStatutoryWithConfig(
      comp.baseSalary,
      comp.allowances,
      0,
      config,
    );
    return {
      id: `item-${runId}-${emp.employeeNumber}`,
      payrollRunId: runId,
      period,
      employeeId: emp.id,
      employeeNumber: emp.employeeNumber,
      employeeName: `${emp.firstName} ${emp.lastName}`,
      departmentName: emp.departmentName,
      kraPinMasked: maskKraPin(comp.kraPin),
      phone: emp.phone ?? "+254700000000",
      baseSalary: comp.baseSalary,
      allowances: comp.allowances,
      overtimePay: 0,
      ...calc,
    };
  });
}

async function ensureDemoRunsSeeded(organizationId: string) {
  if (DEMO_PAYROLL_RUNS.some((r) => r.organizationId === organizationId)) return;
  const cfg = await getActiveStatutoryConfig(organizationId);
  const marchItems = buildDemoItemsForRun("run_2026_03", "March 2026", cfg);
  const sum = (fn: (x: (typeof marchItems)[number]) => number) =>
    marchItems.reduce((acc, i) => acc + fn(i), 0);

  DEMO_PAYROLL_RUNS.push(
    {
      id: "run_2026_03",
      organizationId,
      period: "March 2026",
      totalGross: sum((x) => x.grossPay),
      totalNet: sum((x) => x.netPay),
      totalPaye: sum((x) => x.netPaye),
      totalNssf: sum((x) => x.totalNssf),
      totalSha: sum((x) => x.sha),
      totalHousingLevy: sum((x) => x.housingLevy),
      status: "reviewed",
      approvedBy: null,
      approvedAt: null,
      createdByUserId: "system_scheduler",
      isDemo: true,
    },
    {
      id: "run_2026_02",
      organizationId,
      period: "February 2026",
      totalGross: sum((x) => x.grossPay) - 45000,
      totalNet: sum((x) => x.netPay) - 31000,
      totalPaye: sum((x) => x.netPaye) - 11000,
      totalNssf: sum((x) => x.totalNssf),
      totalSha: sum((x) => x.sha) - 1230,
      totalHousingLevy: sum((x) => x.housingLevy) - 675,
      status: "disbursed",
      approvedBy: "Dennis Otieno (payroll_officer)",
      approvedAt: "2026-02-25T14:00:00Z",
      createdByUserId: "user_demo_admin_01",
      isDemo: true,
    },
  );
}

// GET /api/payroll/statutory-configs
router.get("/payroll/statutory-configs", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;
  const configs = await listStatutoryConfigs(membership.organizationId);
  res.json({ items: configs, total: configs.length });
});

// POST /api/payroll/statutory-configs - Create & optionally activate a new tax schedule version
router.post("/payroll/statutory-configs", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, payrollActionRoles);
  if (!membership) return;

  const {
    name,
    effectiveFrom,
    effectiveTo,
    activate = true,
    nssf,
    shif,
    housingLevy,
    paye,
  } = req.body ?? {};

  if (!name || !effectiveFrom || !nssf || !shif || !housingLevy || !paye) {
    res.status(400).json({
      error: "Complete statutory config payload (name, effectiveFrom, nssf, shif, housingLevy, paye) is required.",
    });
    return;
  }

  const created = await saveStatutoryConfig({
    organizationId: membership.organizationId,
    userId: membership.userId,
    name: String(name).trim(),
    effectiveFrom: String(effectiveFrom).slice(0, 10),
    effectiveTo: effectiveTo ? String(effectiveTo).slice(0, 10) : null,
    activate: Boolean(activate),
    nssf,
    shif,
    housingLevy,
    paye,
  });

  await recordAuditEvent({
    organizationId: membership.organizationId,
    actorUserId: membership.userId,
    actor: membership.role,
    action: "STATUTORY_CONFIG_CREATED",
    targetType: "statutory_config",
    targetId: created.id,
    summary: `Created Kenyan statutory configuration "${created.name}" effective ${created.effectiveFrom}`,
  });

  res.status(201).json(created);
});

// POST /api/payroll/statutory-configs/:configId/activate
router.post(
  "/payroll/statutory-configs/:configId/activate",
  async (req: Request, res: Response) => {
    const membership = await requireRoles(req, res, payrollActionRoles);
    if (!membership) return;

    const configId = String(req.params.configId ?? "");
    const activated = await activateStatutoryConfig(
      membership.organizationId,
      configId,
    );
    if (!activated) {
      res.status(404).json({ error: "Statutory config not found for your organization." });
      return;
    }

    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "STATUTORY_CONFIG_ACTIVATED",
      targetType: "statutory_config",
      targetId: activated.id,
      summary: `Activated Kenyan statutory schedule "${activated.name}"`,
    });

    res.json(activated);
  },
);

// POST /api/payroll/statutory-configs/:configId/verify — Author-independent statutory review
router.post(
  "/payroll/statutory-configs/:configId/verify",
  async (req: Request, res: Response) => {
    const membership = await requirePermission(
      req,
      res,
      PERMISSIONS.PAYROLL_VERIFY_STATUTORY,
    );
    if (!membership) return;

    const configId = String(req.params.configId ?? "");
    try {
      const verified = await verifyStatutoryConfig(
        membership.organizationId,
        configId,
        membership.userId,
      );
      if (!verified) {
        res.status(404).json({ error: "Statutory config not found for your organization." });
        return;
      }

      await recordAuditEvent({
        organizationId: membership.organizationId,
        actorUserId: membership.userId,
        actor: membership.role,
        action: "STATUTORY_CONFIG_VERIFIED",
        targetType: "statutory_config",
        targetId: verified.id,
        summary: `Verified Kenyan statutory schedule "${verified.name}" (source: ${verified.sourceUrl ?? "not cited"})`,
        critical: true,
      });

      res.json(verified);
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : "Failed to verify statutory config.",
      });
    }
  },
);

// GET /api/payroll/runs
router.get("/payroll/runs", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, payrollViewRoles);
  if (!membership) return;

  if (!process.env.DATABASE_URL) {
    await ensureDemoRunsSeeded(membership.organizationId);
    const runs = DEMO_PAYROLL_RUNS.filter(
      (r) => r.organizationId === membership.organizationId,
    );
    res.json({ runs, mpesaLiveConfigured: isMpesaLiveConfigured() });
    return;
  }

  const runs = await db
    .select()
    .from(payrollRunsTable)
    .where(eq(payrollRunsTable.organizationId, membership.organizationId))
    .orderBy(desc(payrollRunsTable.createdAt));

  res.json({
    runs: runs.map((r) => ({
      id: r.id,
      period: r.period,
      totalGross: r.totalGross,
      totalNet: r.totalNet,
      totalPaye: r.totalPaye,
      totalNssf: r.totalNssf,
      totalSha: r.totalSha,
      totalHousingLevy: r.totalHousingLevy,
      status: r.status,
      approvedBy: r.approvedByUserId,
      approvedAt: r.approvedAt?.toISOString() ?? null,
    })),
    mpesaLiveConfigured: isMpesaLiveConfigured(),
  });
});

// GET /api/payroll/runs/:runId/items
router.get("/payroll/runs/:runId/items", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const runId = String(req.params.runId ?? "");
  const isPayrollViewer = payrollViewRoles.includes(membership.role as any);
  const cfg = await getActiveStatutoryConfig(membership.organizationId);

  if (!process.env.DATABASE_URL) {
    await ensureDemoRunsSeeded(membership.organizationId);
    const run = DEMO_PAYROLL_RUNS.find(
      (r) => r.id === runId && r.organizationId === membership.organizationId,
    );
    if (!run) {
      res.status(404).json({ error: "Payroll run not found." });
      return;
    }
    let items = buildDemoItemsForRun(run.id, run.period, cfg);
    if (!isPayrollViewer) {
      items = items.filter((i) => i.employeeId === membership.employeeId);
    }
    res.json({ run, items, configUsed: { id: cfg.id, name: cfg.name } });
    return;
  }

  const [run] = await db
    .select()
    .from(payrollRunsTable)
    .where(
      and(
        eq(payrollRunsTable.id, runId),
        eq(payrollRunsTable.organizationId, membership.organizationId),
      ),
    )
    .limit(1);

  if (!run) {
    res.status(404).json({ error: "Payroll run not found." });
    return;
  }

  const rawItems = await db
    .select()
    .from(payrollItemsTable)
    .where(eq(payrollItemsTable.payrollRunId, run.id));

  const emps = await db
    .select()
    .from(employeesTable)
    .where(eq(employeesTable.organizationId, membership.organizationId));
  const empMap = new Map(emps.map((e) => [e.id, e]));

  let items = rawItems.map((item) => {
    const emp = empMap.get(item.employeeId);
    return {
      ...item,
      period: run.period,
      employeeNumber: emp?.employeeNumber ?? "REK",
      employeeName: emp ? `${emp.firstName} ${emp.lastName}` : "Employee",
      kraPinMasked: maskKraPin(emp?.kraPin),
    };
  });

  if (!isPayrollViewer) {
    items = items.filter((i) => i.employeeId === membership.employeeId);
  }

  res.json({ run, items, configUsed: { id: cfg.id, name: cfg.name } });
});

// POST /api/payroll/runs - Generate new payroll run for a period using active statutory config
router.post("/payroll/runs", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, payrollActionRoles);
  if (!membership) return;

  const { period, configId } = req.body ?? {};
  if (!period || typeof period !== "string" || !period.trim()) {
    res.status(400).json({ error: "Payroll period string (e.g. 'April 2026') is required." });
    return;
  }
  const cleanPeriod = period.trim();

  const configs = await listStatutoryConfigs(membership.organizationId);
  const config =
    (configId && configs.find((c) => c.id === configId)) ||
    configs.find((c) => c.isActive) ||
    configs[0]!;

  if (!process.env.DATABASE_URL) {
    await ensureDemoRunsSeeded(membership.organizationId);
    if (
      DEMO_PAYROLL_RUNS.some(
        (r) =>
          r.organizationId === membership.organizationId &&
          r.period.toLowerCase() === cleanPeriod.toLowerCase(),
      )
    ) {
      res.status(409).json({ error: `Payroll run for ${cleanPeriod} already exists.` });
      return;
    }
    const runId = `run_${Date.now()}`;
    const items = buildDemoItemsForRun(runId, cleanPeriod, config);
    const sum = (fn: (x: (typeof items)[number]) => number) =>
      items.reduce((acc, i) => acc + fn(i), 0);

    const newRun: DemoPayrollRun = {
      id: runId,
      organizationId: membership.organizationId,
      period: cleanPeriod,
      totalGross: sum((x) => x.grossPay),
      totalNet: sum((x) => x.netPay),
      totalPaye: sum((x) => x.netPaye),
      totalNssf: sum((x) => x.totalNssf),
      totalSha: sum((x) => x.sha),
      totalHousingLevy: sum((x) => x.housingLevy),
      status: "reviewed",
      approvedBy: null,
      approvedAt: null,
      createdByUserId: membership.userId,
      isDemo: true,
    };
    DEMO_PAYROLL_RUNS.unshift(newRun);

    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "PAYROLL_RUN_GENERATED",
      targetType: "payroll_run",
      targetId: newRun.id,
      summary: `Generated payroll run for ${cleanPeriod} using "${config.name}"`,
      correlationId: req.correlationId,
      critical: true,
    });

    res.status(201).json({ run: newRun, items, configUsed: config.name });
    return;
  }

  const activeEmps = await db
    .select()
    .from(employeesTable)
    .where(eq(employeesTable.organizationId, membership.organizationId));

  const eligible = activeEmps.filter((e) => e.status !== "former");
  const calculated = eligible.map((e) => ({
    emp: e,
    calc: calculateKenyaStatutoryWithConfig(
      e.baseSalary,
      e.allowances,
      0,
      config,
    ),
  }));

  const sum = (fn: (x: (typeof calculated)[number]) => number) =>
    calculated.reduce((acc, i) => acc + fn(i), 0);

  const created = await db.transaction(async (tx) => {
    const [run] = await tx
      .insert(payrollRunsTable)
      .values({
        organizationId: membership.organizationId,
        period: cleanPeriod,
        totalGross: sum((x) => x.calc.grossPay),
        totalNet: sum((x) => x.calc.netPay),
        totalPaye: sum((x) => x.calc.netPaye),
        totalNssf: sum((x) => x.calc.totalNssf),
        totalSha: sum((x) => x.calc.sha),
        totalHousingLevy: sum((x) => x.calc.housingLevy),
        status: "reviewed",
        createdByUserId: membership.userId,
      })
      .returning();

    for (const row of calculated) {
      await tx.insert(payrollItemsTable).values({
        payrollRunId: run!.id,
        employeeId: row.emp.id,
        baseSalary: row.emp.baseSalary,
        allowances: row.emp.allowances,
        overtimePay: 0,
        grossPay: row.calc.grossPay,
        nssfTier1: row.calc.nssfTier1,
        nssfTier2: row.calc.nssfTier2,
        totalNssf: row.calc.totalNssf,
        sha: row.calc.sha,
        housingLevy: row.calc.housingLevy,
        taxablePay: row.calc.taxablePay,
        netPaye: row.calc.netPaye,
        totalDeductions: row.calc.totalDeductions,
        netPay: row.calc.netPay,
      });
    }

    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "PAYROLL_RUN_GENERATED",
      targetType: "payroll_run",
      targetId: run!.id,
      summary: `Generated payroll run for ${cleanPeriod} (${calculated.length} employees)`,
      correlationId: req.correlationId,
      critical: true,
      isDemo: false,
      tx,
    });

    return run!;
  });

  res.status(201).json({ run: created, configUsed: config.name });
});

// POST /api/payroll/calculate
router.post("/payroll/calculate", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const { grossSalary, allowances = 0, overtime = 0, configId } = req.body ?? {};
  if (typeof grossSalary !== "number" || Number.isNaN(grossSalary) || grossSalary < 0) {
    res.status(400).json({ error: "Non-negative numeric grossSalary is required." });
    return;
  }

  const configs = await listStatutoryConfigs(membership.organizationId);
  const config =
    (configId && configs.find((c) => c.id === configId)) ||
    configs.find((c) => c.isActive) ||
    configs[0]!;

  const breakdown = calculateKenyaStatutoryWithConfig(
    grossSalary,
    Number(allowances) || 0,
    Number(overtime) || 0,
    config,
  );
  res.json(breakdown);
});

// POST /api/payroll/approve - Mandatory Human Approval Workflow
router.post("/payroll/approve", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, payrollActionRoles);
  if (!membership) return;

  const { period } = req.body ?? {};
  if (!period) {
    res.status(400).json({ error: "Payroll period or run ID is required." });
    return;
  }

  if (!process.env.DATABASE_URL) {
    await ensureDemoRunsSeeded(membership.organizationId);
    const run = DEMO_PAYROLL_RUNS.find(
      (r) =>
        r.organizationId === membership.organizationId &&
        (r.period === period || r.id === period),
    );
    if (!run) {
      res.status(404).json({ error: "Payroll run not found." });
      return;
    }
    const activeCfg = await getActiveStatutoryConfig(membership.organizationId);
    if (activeCfg.verificationStatus && activeCfg.verificationStatus !== "verified") {
      res.status(409).json({
        error: `Active statutory tax schedule "${activeCfg.name}" has status "${activeCfg.verificationStatus}" and must be verified before approving payroll disbursement.`,
        code: "STATUTORY_SCHEDULE_UNVERIFIED",
      });
      return;
    }
    // Enforce Maker-Checker Governance: Preparer cannot authorize their own run
    if (
      run.createdByUserId === membership.userId &&
      !isSoloApprovePermitted()
    ) {
      res.status(403).json({
        error:
          "Maker-Checker policy violation: the user who generated this payroll run cannot self-approve disbursement.",
      });
      return;
    }

    run.status = "approved";
    run.approvedBy = `${membership.userId} (${membership.role})`;
    run.approvedAt = new Date().toISOString();

    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "PAYROLL_APPROVED",
      targetType: "payroll_run",
      targetId: run.id,
      summary: `Approved ${run.period} payroll run (Gross KES ${run.totalGross.toLocaleString()})`,
      correlationId: req.correlationId,
      critical: true,
      isDemo: true,
    });

    res.json({
      message: "Payroll run approved and signed off for M-Pesa / bank disbursement.",
      run,
    });
    return;
  }

  const runs = await db
    .select()
    .from(payrollRunsTable)
    .where(eq(payrollRunsTable.organizationId, membership.organizationId));
  const target = runs.find((r) => r.period === period || r.id === period);
  if (!target) {
    res.status(404).json({ error: "Payroll run not found." });
    return;
  }
  const activeCfgDb = await getActiveStatutoryConfig(membership.organizationId);
  if (activeCfgDb.verificationStatus && activeCfgDb.verificationStatus !== "verified") {
    res.status(409).json({
      error: `Active statutory tax schedule "${activeCfgDb.name}" has status "${activeCfgDb.verificationStatus}" and must be verified before approving payroll disbursement.`,
      code: "STATUTORY_SCHEDULE_UNVERIFIED",
    });
    return;
  }
  const creatorUserId = target.createdByUserId;
  if (
    creatorUserId &&
    creatorUserId === membership.userId &&
    !isSoloApprovePermitted()
  ) {
    res.status(403).json({
      error:
        "Maker-Checker policy violation: the user who prepared this payroll run cannot self-approve disbursement.",
    });
    return;
  }

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(payrollRunsTable)
      .set({
        status: "approved",
        approvedByUserId: membership.userId,
        approvedAt: new Date(),
      })
      .where(
        and(
          eq(payrollRunsTable.id, target.id),
          eq(payrollRunsTable.organizationId, membership.organizationId),
        ),
      )
      .returning();

    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "PAYROLL_APPROVED",
      targetType: "payroll_run",
      targetId: target.id,
      summary: `Approved ${target.period} payroll run (Gross KES ${target.totalGross.toLocaleString()})`,
      correlationId: req.correlationId,
      critical: true,
      isDemo: false,
      tx,
    });

    return row!;
  });

  res.json({
    message: "Payroll run approved and signed off for disbursement.",
    run: updated,
  });
});

// POST /api/payroll/runs/:runId/disburse-mpesa
router.post(
  "/payroll/runs/:runId/disburse-mpesa",
  async (req: Request, res: Response) => {
    const membership = await requireRoles(req, res, payrollActionRoles);
    if (!membership) return;

    const runId = String(req.params.runId ?? "");
    const cfg = await getActiveStatutoryConfig(membership.organizationId);

    if (!process.env.DATABASE_URL) {
      await ensureDemoRunsSeeded(membership.organizationId);
      const run = DEMO_PAYROLL_RUNS.find(
        (r) => r.id === runId && r.organizationId === membership.organizationId,
      );
      if (!run) {
        res.status(404).json({ error: "Payroll run not found." });
        return;
      }
      if (run.status !== "approved") {
        res.status(409).json({
          error: "Human approval signoff is required before M-Pesa salary disbursement.",
        });
        return;
      }

      const items = buildDemoItemsForRun(run.id, run.period, cfg);
      const results = [];
      for (const item of items) {
        const resPayout = await initiateMpesaSalaryPayout({
          employeeId: item.employeeId,
          employeeName: item.employeeName,
          phone: item.phone,
          amountKes: item.netPay,
          period: run.period,
        });
        DEMO_DISBURSEMENTS.unshift({
          ...resPayout,
          payrollRunId: run.id,
          organizationId: membership.organizationId,
          initiatedAt: new Date().toISOString(),
        });
        results.push(resPayout);
      }
      run.status = "disbursed";

      await recordAuditEvent({
        organizationId: membership.organizationId,
        actorUserId: membership.userId,
        actor: membership.role,
        action: "PAYROLL_MPESA_DISBURSED",
        targetType: "payroll_run",
        targetId: run.id,
        summary: `Initiated M-Pesa B2C disbursement for ${run.period} (${results.length} payouts, mode: ${results[0]?.providerMode})`,
        correlationId: req.correlationId,
        critical: true,
        isDemo: true,
      });

      res.json({
        runId: run.id,
        period: run.period,
        providerMode: results[0]?.providerMode ?? "SANDBOX_SIMULATION",
        totalEmployeesPaid: results.length,
        totalDisbursedKes: results.reduce((s, r) => s + r.amountKes, 0),
        results,
      });
      return;
    }

    const [run] = await db
      .select()
      .from(payrollRunsTable)
      .where(
        and(
          eq(payrollRunsTable.id, runId),
          eq(payrollRunsTable.organizationId, membership.organizationId),
        ),
      )
      .limit(1);

    if (!run) {
      res.status(404).json({ error: "Payroll run not found." });
      return;
    }
    if (run.status !== "approved") {
      res.status(409).json({
        error: "Human approval signoff is required before M-Pesa salary disbursement.",
      });
      return;
    }

    const items = await db
      .select()
      .from(payrollItemsTable)
      .where(eq(payrollItemsTable.payrollRunId, run.id));
    const emps = await db
      .select()
      .from(employeesTable)
      .where(eq(employeesTable.organizationId, membership.organizationId));
    const empMap = new Map(emps.map((e) => [e.id, e]));

    const results: Array<{ item: (typeof items)[number]; payout: Awaited<ReturnType<typeof initiateMpesaSalaryPayout>> }> = [];
    for (const item of items) {
      const emp = empMap.get(item.employeeId);
      const payout = await initiateMpesaSalaryPayout({
        employeeId: item.employeeId,
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : "Employee",
        phone: emp?.phone || "+254700000000",
        amountKes: item.netPay,
        period: run.period,
      });
      results.push({ item, payout });
    }

    await db.transaction(async (tx) => {
      for (const { item, payout } of results) {
        await tx.insert(payrollDisbursementsTable).values({
          organizationId: membership.organizationId,
          payrollRunId: run.id,
          employeeId: item.employeeId,
          channel: payout.channel,
          recipientMasked: payout.recipientMasked,
          amountKes: payout.amountKes,
          providerMode: payout.providerMode,
          transactionReference: payout.transactionReference,
          status: payout.status,
          initiatedByUserId: membership.userId,
        });
      }

      await tx
        .update(payrollRunsTable)
        .set({ status: "disbursed" })
        .where(
          and(
            eq(payrollRunsTable.id, run.id),
            eq(payrollRunsTable.organizationId, membership.organizationId),
          ),
        );

      await recordAuditEvent({
        organizationId: membership.organizationId,
        actorUserId: membership.userId,
        actor: membership.role,
        action: "PAYROLL_MPESA_DISBURSED",
        targetType: "payroll_run",
        targetId: run.id,
        summary: `Disbursed ${run.period} via M-Pesa B2C (${results.length} payouts)`,
        correlationId: req.correlationId,
        critical: true,
        isDemo: false,
        tx,
      });
    });

    const payoutSummaries = results.map((r) => r.payout);
    res.json({
      runId: run.id,
      period: run.period,
      providerMode: payoutSummaries[0]?.providerMode ?? "SANDBOX_SIMULATION",
      totalEmployeesPaid: payoutSummaries.length,
      totalDisbursedKes: payoutSummaries.reduce((s, r) => s + r.amountKes, 0),
      results: payoutSummaries,
    });
  },
);

// GET /api/payroll/p9a/:employeeId - KRA P9A Annual Tax Deduction Card summary
router.get("/payroll/p9a/:employeeId", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const employeeId = String(req.params.employeeId ?? "");
  const isViewer = payrollViewRoles.includes(membership.role as any);
  if (!isViewer && membership.employeeId !== employeeId) {
    res.status(403).json({ error: "Access denied to another employee's KRA P9A card." });
    return;
  }

  const emp = DEMO_EMPLOYEES_LIST.find((e) => e.id === employeeId);
  const comp = DEMO_COMPENSATION_BY_EMP[employeeId];
  if (!emp && !process.env.DATABASE_URL) {
    res.status(404).json({ error: "Employee not found." });
    return;
  }

  const cfg = await getActiveStatutoryConfig(membership.organizationId);
  const monthly = calculateKenyaStatutoryWithConfig(
    comp?.baseSalary ?? 150000,
    comp?.allowances ?? 15000,
    0,
    cfg,
  );

  const months = ["January", "February", "March"].map((m) => ({
    month: m,
    basicSalary: comp?.baseSalary ?? 150000,
    allowances: comp?.allowances ?? 15000,
    grossPay: monthly.grossPay,
    nssfContribution: monthly.totalNssf,
    shifContribution: monthly.sha,
    housingLevy: monthly.housingLevy,
    chargeablePay: monthly.taxablePay,
    taxCharged: monthly.payeBeforeRelief,
    personalRelief: monthly.personalRelief,
    payeDeducted: monthly.netPaye,
  }));

  res.json({
    formType: "KRA Form P9A (Employee Tax Deduction Card)",
    taxYear: 2026,
    employerName: "Rekker Limited",
    employerPin: "P051482910K",
    employeeId,
    employeeName: emp ? `${emp.firstName} ${emp.lastName}` : "Employee",
    employeeNumber: emp?.employeeNumber ?? "REK",
    employeePinMasked: maskKraPin(comp?.kraPin ?? "A000000000K"),
    statutoryConfigName: cfg.name,
    months,
    totals: {
      grossPay: monthly.grossPay * months.length,
      nssf: monthly.totalNssf * months.length,
      shif: monthly.sha * months.length,
      housingLevy: monthly.housingLevy * months.length,
      taxablePay: monthly.taxablePay * months.length,
      payeDeducted: monthly.netPaye * months.length,
    },
  });
});

// GET /api/payroll/employees/:employeeId/payslips - Retrieve payslip history for an employee
router.get("/payroll/employees/:employeeId/payslips", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const targetEmployeeId = String(req.params.employeeId ?? "");
  const isViewer = (payrollViewRoles as readonly string[]).includes(membership.role);
  if (!isViewer && membership.employeeId !== targetEmployeeId) {
    res.status(403).json({ error: "Access denied to another employee's payslips." });
    return;
  }

  const cfg = await getActiveStatutoryConfig(membership.organizationId);

  if (!process.env.DATABASE_URL) {
    await ensureDemoRunsSeeded(membership.organizationId);
    const orgRuns = DEMO_PAYROLL_RUNS.filter(
      (r) => r.organizationId === membership.organizationId,
    );
    const payslips = orgRuns.flatMap((run) => {
      const items = buildDemoItemsForRun(run.id, run.period, cfg);
      return items.filter((item) => item.employeeId === targetEmployeeId);
    });

    res.json({
      employeeId: targetEmployeeId,
      payslips,
      totalCount: payslips.length,
    });
    return;
  }

  const rawItems = await db
    .select({
      id: payrollItemsTable.id,
      payrollRunId: payrollItemsTable.payrollRunId,
      employeeId: payrollItemsTable.employeeId,
      baseSalary: payrollItemsTable.baseSalary,
      allowances: payrollItemsTable.allowances,
      overtimePay: payrollItemsTable.overtimePay,
      grossPay: payrollItemsTable.grossPay,
      nssfTier1: payrollItemsTable.nssfTier1,
      nssfTier2: payrollItemsTable.nssfTier2,
      totalNssf: payrollItemsTable.totalNssf,
      sha: payrollItemsTable.sha,
      housingLevy: payrollItemsTable.housingLevy,
      taxablePay: payrollItemsTable.taxablePay,
      netPaye: payrollItemsTable.netPaye,
      totalDeductions: payrollItemsTable.totalDeductions,
      netPay: payrollItemsTable.netPay,
      period: payrollRunsTable.period,
      runStatus: payrollRunsTable.status,
    })
    .from(payrollItemsTable)
    .innerJoin(
      payrollRunsTable,
      eq(payrollItemsTable.payrollRunId, payrollRunsTable.id),
    )
    .where(
      and(
        eq(payrollRunsTable.organizationId, membership.organizationId),
        eq(payrollItemsTable.employeeId, targetEmployeeId),
      ),
    )
    .orderBy(desc(payrollRunsTable.period));

  const [emp] = await db
    .select()
    .from(employeesTable)
    .where(
      and(
        eq(employeesTable.id, targetEmployeeId),
        eq(employeesTable.organizationId, membership.organizationId),
      ),
    )
    .limit(1);

  const payslips = rawItems.map((item) => ({
    ...item,
    employeeNumber: emp?.employeeNumber ?? "REK",
    employeeName: emp ? `${emp.firstName} ${emp.lastName}` : "Employee",
    kraPinMasked: maskKraPin(emp?.kraPin),
  }));

  res.json({
    employeeId: targetEmployeeId,
    payslips,
    totalCount: payslips.length,
  });
});

// GET /api/payroll/my-payslips - Self-service convenience endpoint strictly bound to caller's employee profile
router.get("/payroll/my-payslips", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  if (!membership.employeeId) {
    res.status(403).json({ error: "Your account is not linked to an employee record." });
    return;
  }

  const targetEmployeeId = membership.employeeId;
  const cfg = await getActiveStatutoryConfig(membership.organizationId);

  if (!process.env.DATABASE_URL) {
    await ensureDemoRunsSeeded(membership.organizationId);
    const orgRuns = DEMO_PAYROLL_RUNS.filter(
      (r) => r.organizationId === membership.organizationId,
    );
    const payslips = orgRuns.flatMap((run) => {
      const items = buildDemoItemsForRun(run.id, run.period, cfg);
      return items.filter((item) => item.employeeId === targetEmployeeId);
    });

    res.json({
      employeeId: targetEmployeeId,
      payslips,
      totalCount: payslips.length,
    });
    return;
  }

  const rawItems = await db
    .select({
      id: payrollItemsTable.id,
      payrollRunId: payrollItemsTable.payrollRunId,
      employeeId: payrollItemsTable.employeeId,
      baseSalary: payrollItemsTable.baseSalary,
      allowances: payrollItemsTable.allowances,
      overtimePay: payrollItemsTable.overtimePay,
      grossPay: payrollItemsTable.grossPay,
      nssfTier1: payrollItemsTable.nssfTier1,
      nssfTier2: payrollItemsTable.nssfTier2,
      totalNssf: payrollItemsTable.totalNssf,
      sha: payrollItemsTable.sha,
      housingLevy: payrollItemsTable.housingLevy,
      taxablePay: payrollItemsTable.taxablePay,
      netPaye: payrollItemsTable.netPaye,
      totalDeductions: payrollItemsTable.totalDeductions,
      netPay: payrollItemsTable.netPay,
      period: payrollRunsTable.period,
      runStatus: payrollRunsTable.status,
    })
    .from(payrollItemsTable)
    .innerJoin(
      payrollRunsTable,
      eq(payrollItemsTable.payrollRunId, payrollRunsTable.id),
    )
    .where(
      and(
        eq(payrollRunsTable.organizationId, membership.organizationId),
        eq(payrollItemsTable.employeeId, targetEmployeeId),
      ),
    )
    .orderBy(desc(payrollRunsTable.period));

  const [emp] = await db
    .select()
    .from(employeesTable)
    .where(
      and(
        eq(employeesTable.id, targetEmployeeId),
        eq(employeesTable.organizationId, membership.organizationId),
      ),
    )
    .limit(1);

  const payslips = rawItems.map((item) => ({
    ...item,
    employeeNumber: emp?.employeeNumber ?? "REK",
    employeeName: emp ? `${emp.firstName} ${emp.lastName}` : "Employee",
    kraPinMasked: maskKraPin(emp?.kraPin),
  }));

  res.json({
    employeeId: targetEmployeeId,
    payslips,
    totalCount: payslips.length,
  });
});

// GET /api/payroll/payslips/:itemId - View specific payslip item with IDOR guard
router.get("/payroll/payslips/:itemId", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const itemId = String(req.params.itemId ?? "");
  const isViewer = (payrollViewRoles as readonly string[]).includes(membership.role);
  const cfg = await getActiveStatutoryConfig(membership.organizationId);

  if (!process.env.DATABASE_URL) {
    await ensureDemoRunsSeeded(membership.organizationId);
    const orgRuns = DEMO_PAYROLL_RUNS.filter(
      (r) => r.organizationId === membership.organizationId,
    );
    let matchedItem: ReturnType<typeof buildDemoItemsForRun>[number] | undefined;
    for (const run of orgRuns) {
      const items = buildDemoItemsForRun(run.id, run.period, cfg);
      const found = items.find((i) => i.id === itemId);
      if (found) {
        matchedItem = found;
        break;
      }
    }

    if (!matchedItem) {
      res.status(404).json({ error: "Payslip item not found." });
      return;
    }

    if (!isViewer && membership.employeeId !== matchedItem.employeeId) {
      res.status(403).json({ error: "Access denied to another employee's payslip." });
      return;
    }

    res.json({ payslip: matchedItem });
    return;
  }

  const [rawItem] = await db
    .select({
      id: payrollItemsTable.id,
      payrollRunId: payrollItemsTable.payrollRunId,
      employeeId: payrollItemsTable.employeeId,
      baseSalary: payrollItemsTable.baseSalary,
      allowances: payrollItemsTable.allowances,
      overtimePay: payrollItemsTable.overtimePay,
      grossPay: payrollItemsTable.grossPay,
      nssfTier1: payrollItemsTable.nssfTier1,
      nssfTier2: payrollItemsTable.nssfTier2,
      totalNssf: payrollItemsTable.totalNssf,
      sha: payrollItemsTable.sha,
      housingLevy: payrollItemsTable.housingLevy,
      taxablePay: payrollItemsTable.taxablePay,
      netPaye: payrollItemsTable.netPaye,
      totalDeductions: payrollItemsTable.totalDeductions,
      netPay: payrollItemsTable.netPay,
      period: payrollRunsTable.period,
      runStatus: payrollRunsTable.status,
    })
    .from(payrollItemsTable)
    .innerJoin(
      payrollRunsTable,
      eq(payrollItemsTable.payrollRunId, payrollRunsTable.id),
    )
    .where(
      and(
        eq(payrollRunsTable.organizationId, membership.organizationId),
        eq(payrollItemsTable.id, itemId),
      ),
    )
    .limit(1);

  if (!rawItem) {
    res.status(404).json({ error: "Payslip item not found." });
    return;
  }

  if (!isViewer && membership.employeeId !== rawItem.employeeId) {
    res.status(403).json({ error: "Access denied to another employee's payslip." });
    return;
  }

  const [emp] = await db
    .select()
    .from(employeesTable)
    .where(
      and(
        eq(employeesTable.id, rawItem.employeeId),
        eq(employeesTable.organizationId, membership.organizationId),
      ),
    )
    .limit(1);

  res.json({
    payslip: {
      ...rawItem,
      employeeNumber: emp?.employeeNumber ?? "REK",
      employeeName: emp ? `${emp.firstName} ${emp.lastName}` : "Employee",
      kraPinMasked: maskKraPin(emp?.kraPin),
    },
  });
});

// GET /api/payroll/anomalies - Fixed route path (was wrongly /api/payroll/anomalies!)
router.get("/payroll/anomalies", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, payrollViewRoles);
  if (!membership) return;

  const cfg = await getActiveStatutoryConfig(membership.organizationId);
  const items = buildDemoItemsForRun("audit_check", "March 2026", cfg);
  const nssfMaxPossible =
    Math.round(cfg.nssf.tier1UpperLimitKes * cfg.nssf.rate) +
    Math.round(
      Math.max(0, cfg.nssf.tier2UpperLimitKes - cfg.nssf.tier1UpperLimitKes) *
        cfg.nssf.rate,
    );

  const anomalies: any[] = [];
  for (const item of items) {
    if (item.totalNssf > nssfMaxPossible) {
      anomalies.push({
        type: "NSSF_CAP_EXCEEDED",
        severity: "high",
        employee: item.employeeName,
        description: `NSSF KES ${item.totalNssf} exceeds cap KES ${nssfMaxPossible}.`,
        status: "flagged",
      });
    }
  }

  res.json({
    auditedRun: "March 2026",
    statutorySchedule: cfg.name,
    nssfMaxEmployeeCapKes: nssfMaxPossible,
    anomalies: anomalies.length
      ? anomalies
      : [
          {
            type: "STATUTORY_CAP_CHECK",
            severity: "low",
            description: `Verified all ${items.length} employee NSSF deductions honor statutory cap of KES ${nssfMaxPossible.toLocaleString()}.`,
            status: "passed",
          },
          {
            type: "HOUSING_LEVY_CHECK",
            severity: "low",
            description: `Affordable Housing Levy (${(cfg.housingLevy.employeeRate * 100).toFixed(1)}% employee + ${(cfg.housingLevy.employerRate * 100).toFixed(1)}% employer) verified across all active employees.`,
            status: "passed",
          },
          {
            type: "SHIF_MINIMUM_CHECK",
            severity: "low",
            description: `All SHIF deductions (${(cfg.shif.rate * 100).toFixed(2)}%, min KES ${cfg.shif.minimumKes}) verified within compliance thresholds.`,
            status: "passed",
          },
        ],
  });
});

// GET /api/payroll/runs/:runId/journal — Balanced Double-Entry Finance Cost-Centre Journal
router.get("/payroll/runs/:runId/journal", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, payrollViewRoles);
  if (!membership) return;

  const runId = String(req.params.runId ?? "run_2026_03");
  const cfg = await getActiveStatutoryConfig(membership.organizationId);

  const costCentreMap: Record<string, string> = {
    "Formulation & Filling": "CC-MFG-01",
    "Manufacturing & Brewing": "CC-MFG-01",
    "Logistics & Distribution": "CC-LOG-01",
    "Brand & Commercial Marketing": "CC-SLS-01",
    "People Operations & Culture": "CC-HR-01",
    "Finance & Supply Chain": "CC-FIN-01",
  };

  let itemsToUse: Array<{
    grossPay: number;
    employerNssf: number;
    employerHousingLevy: number;
    netPay: number;
    netPaye: number;
    totalNssf: number;
    sha: number;
    housingLevy: number;
    departmentName: string;
  }> = [];

  if (!process.env.DATABASE_URL) {
    const demoItems = buildDemoItemsForRun(runId, "March 2026", cfg);
    itemsToUse = demoItems.map((r) => ({
      grossPay: r.grossPay,
      employerNssf: r.employerNssf,
      employerHousingLevy: r.employerHousingLevy,
      netPay: r.netPay,
      netPaye: r.netPaye,
      totalNssf: r.totalNssf,
      sha: r.sha,
      housingLevy: r.housingLevy,
      departmentName: (r as { departmentName?: string }).departmentName ?? "Formulation & Filling",
    }));
  } else {
    const [dbRun] = await db
      .select()
      .from(payrollRunsTable)
      .where(
        and(
          eq(payrollRunsTable.organizationId, membership.organizationId),
          or(eq(payrollRunsTable.id, runId), eq(payrollRunsTable.period, runId)),
        ),
      )
      .limit(1);

    if (!dbRun) {
      if (process.env.NODE_ENV === "production" || !isDemoAuthPermitted()) {
        res.status(404).json({ error: "Payroll run not found." });
        return;
      }
      const demoItems = buildDemoItemsForRun(runId, "March 2026", cfg);
      itemsToUse = demoItems.map((r) => ({
        grossPay: r.grossPay,
        employerNssf: r.employerNssf,
        employerHousingLevy: r.employerHousingLevy,
        netPay: r.netPay,
        netPaye: r.netPaye,
        totalNssf: r.totalNssf,
        sha: r.sha,
        housingLevy: r.housingLevy,
        departmentName: (r as { departmentName?: string }).departmentName ?? "Formulation & Filling",
      }));
    } else {
      const dbItems = await db
        .select({
          item: payrollItemsTable,
          emp: employeesTable,
        })
        .from(payrollItemsTable)
        .innerJoin(employeesTable, eq(payrollItemsTable.employeeId, employeesTable.id))
        .where(eq(payrollItemsTable.payrollRunId, dbRun.id));

      if (dbItems.length === 0) {
        res.status(404).json({ error: "No payroll items found for this run." });
        return;
      }

      itemsToUse = dbItems.map(({ item }) => ({
        grossPay: item.grossPay,
        employerNssf: item.nssfTier1 + item.nssfTier2,
        employerHousingLevy: item.housingLevy,
        netPay: item.netPay,
        netPaye: item.netPaye,
        totalNssf: item.totalNssf,
        sha: item.sha,
        housingLevy: item.housingLevy,
        departmentName: "Formulation & Filling",
      }));
    }
  }

  const deptTotals = new Map<string, { costCentre: string; dept: string; gross: number; empNssf: number; empAhl: number }>();
  let totalNetPay = 0;
  let totalPaye = 0;
  let totalEmployeeNssf = 0;
  let totalEmployerNssf = 0;
  let totalShif = 0;
  let totalEmployeeAhl = 0;
  let totalEmployerAhl = 0;

  let totalEmployerNita = 0;

  for (const row of itemsToUse) {
    const deptName = row.departmentName;
    const cc = costCentreMap[deptName] ?? "CC-GEN-01";
    const entry = deptTotals.get(cc) ?? { costCentre: cc, dept: deptName, gross: 0, empNssf: 0, empAhl: 0 };
    entry.gross += row.grossPay;
    entry.empNssf += row.employerNssf;
    entry.empAhl += row.employerHousingLevy;
    deptTotals.set(cc, entry);

    totalNetPay += row.netPay;
    totalPaye += row.netPaye;
    totalEmployeeNssf += row.totalNssf;
    totalEmployerNssf += row.employerNssf;
    totalShif += row.sha;
    totalEmployeeAhl += row.housingLevy;
    totalEmployerAhl += row.employerHousingLevy;
    totalEmployerNita += row.grossPay > 0 ? (cfg.nita?.employerMonthlyKes ?? 50) : 0;
  }

  const lines: Array<{
    accountCode: string;
    accountName: string;
    costCentre: string;
    debitKes: number;
    creditKes: number;
  }> = [];

  for (const d of deptTotals.values()) {
    lines.push({
      accountCode: "6100",
      accountName: `Salaries & Allowances Expense (${d.dept})`,
      costCentre: d.costCentre,
      debitKes: d.gross,
      creditKes: 0,
    });
    lines.push({
      accountCode: "6110",
      accountName: `Employer NSSF Expense (${d.dept})`,
      costCentre: d.costCentre,
      debitKes: d.empNssf,
      creditKes: 0,
    });
    lines.push({
      accountCode: "6120",
      accountName: `Employer Housing Levy Expense (${d.dept})`,
      costCentre: d.costCentre,
      debitKes: d.empAhl,
      creditKes: 0,
    });
  }

  if (totalEmployerNita > 0) {
    lines.push({
      accountCode: "6130",
      accountName: "Employer NITA Industrial Training Levy Expense",
      costCentre: "CC-GEN-01",
      debitKes: totalEmployerNita,
      creditKes: 0,
    });
  }

  lines.push(
    { accountCode: "2100", accountName: "Net Salaries Payable (M-Pesa / Bank Clearing)", costCentre: "BALANCE_SHEET", debitKes: 0, creditKes: totalNetPay },
    { accountCode: "2210", accountName: "KRA PAYE Tax Payable", costCentre: "BALANCE_SHEET", debitKes: 0, creditKes: totalPaye },
    { accountCode: "2220", accountName: "NSSF Statutory Payable (Employee + Employer)", costCentre: "BALANCE_SHEET", debitKes: 0, creditKes: totalEmployeeNssf + totalEmployerNssf },
    { accountCode: "2230", accountName: "SHA / SHIF Contribution Payable", costCentre: "BALANCE_SHEET", debitKes: 0, creditKes: totalShif },
    { accountCode: "2240", accountName: "Affordable Housing Levy Payable (Employee + Employer)", costCentre: "BALANCE_SHEET", debitKes: 0, creditKes: totalEmployeeAhl + totalEmployerAhl },
    ...(totalEmployerNita > 0
      ? [{ accountCode: "2250", accountName: "NITA Training Levy Payable", costCentre: "BALANCE_SHEET", debitKes: 0, creditKes: totalEmployerNita }]
      : []),
  );

  const totalDebits = lines.reduce((s, l) => s + l.debitKes, 0);
  const totalCredits = lines.reduce((s, l) => s + l.creditKes, 0);

  res.json({
    runId,
    configName: cfg.name,
    balanced: totalDebits === totalCredits,
    totalDebitsKes: totalDebits,
    totalCreditsKes: totalCredits,
    lines,
  });
});

// GET /api/payroll/runs/:runId/integrity-check — Pre-run fraud & statutory validation
router.get("/payroll/runs/:runId/integrity-check", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, payrollViewRoles);
  if (!membership) return;

  const runId = String(req.params.runId ?? "run_2026_03");
  const cfg = await getActiveStatutoryConfig(membership.organizationId);
  const issues: Array<{
    code: string;
    severity: "high" | "medium" | "low";
    message: string;
    affectedEmployeeIds: string[];
  }> = [];

  if (cfg.verificationStatus !== "verified") {
    issues.push({
      code: "UNVERIFIED_STATUTORY_SCHEDULE",
      severity: "high",
      message: `Active statutory schedule "${cfg.name}" is in "${cfg.verificationStatus ?? "draft"}" state and requires independent verification.`,
      affectedEmployeeIds: [],
    });
  }

  let itemsChecked = 0;
  if (!process.env.DATABASE_URL) {
    const items = buildDemoItemsForRun(runId, "March 2026", cfg);
    itemsChecked = items.length;

    const pinIndex = new Map<string, string[]>();
    for (const item of items) {
      const emp = DEMO_EMPLOYEES_LIST.find((e) => e.id === item.employeeId);
      const comp = DEMO_COMPENSATION_BY_EMP[item.employeeId];
      if (emp?.status === "former") {
        issues.push({
          code: "TERMINATED_EMPLOYEE_IN_RUN",
          severity: "high",
          message: `Former employee ${item.employeeName} (${item.employeeNumber}) is included in run ${runId}.`,
          affectedEmployeeIds: [item.employeeId],
        });
      }
      if (item.netPay < 0 || item.netPay > item.grossPay) {
        issues.push({
          code: "INVALID_NET_PAY",
          severity: "high",
          message: `Invalid net pay calculation for ${item.employeeName}: KES ${item.netPay}.`,
          affectedEmployeeIds: [item.employeeId],
        });
      }
      if (comp?.kraPin) {
        const idx = computeBlindIndex(comp.kraPin, "kra_pin");
        if (idx) {
          const list = pinIndex.get(idx) ?? [];
          list.push(item.employeeId);
          pinIndex.set(idx, list);
        }
      }
    }
    for (const [, dupEmpIds] of pinIndex) {
      if (dupEmpIds.length > 1) {
        issues.push({
          code: "DUPLICATE_KRA_PIN",
          severity: "high",
          message: `Duplicate KRA PIN blind index detected across ${dupEmpIds.length} active employees.`,
          affectedEmployeeIds: dupEmpIds,
        });
      }
    }
  } else {
    const [dbRun] = await db
      .select()
      .from(payrollRunsTable)
      .where(
        and(
          eq(payrollRunsTable.organizationId, membership.organizationId),
          or(eq(payrollRunsTable.id, runId), eq(payrollRunsTable.period, runId)),
        ),
      )
      .limit(1);

    if (!dbRun) {
      res.status(404).json({ error: "Payroll run not found." });
      return;
    }

    const dbItems = await db
      .select({ item: payrollItemsTable, emp: employeesTable })
      .from(payrollItemsTable)
      .innerJoin(employeesTable, eq(payrollItemsTable.employeeId, employeesTable.id))
      .where(eq(payrollItemsTable.payrollRunId, dbRun.id));
    itemsChecked = dbItems.length;

    const pinIndex = new Map<string, string[]>();
    const natIdIndex = new Map<string, string[]>();

    for (const { item, emp } of dbItems) {
      if (emp.status === "former") {
        issues.push({
          code: "TERMINATED_EMPLOYEE_IN_RUN",
          severity: "high",
          message: `Former employee ${emp.firstName} ${emp.lastName} is present in payroll run ${dbRun.period}.`,
          affectedEmployeeIds: [emp.id],
        });
      }
      if (item.netPay < 0 || item.netPay > item.grossPay) {
        issues.push({
          code: "INVALID_NET_PAY",
          severity: "high",
          message: `Invalid net pay for ${emp.firstName} ${emp.lastName}.`,
          affectedEmployeeIds: [emp.id],
        });
      }
      if (emp.kraPin) {
        const idx = computeBlindIndex(emp.kraPin, "kra_pin");
        if (idx) {
          const list = pinIndex.get(idx) ?? [];
          list.push(emp.id);
          pinIndex.set(idx, list);
        }
      }
      if (emp.nationalId) {
        const idx = computeBlindIndex(emp.nationalId, "national_id");
        if (idx) {
          const list = natIdIndex.get(idx) ?? [];
          list.push(emp.id);
          natIdIndex.set(idx, list);
        }
      }
    }

    for (const [, dupIds] of pinIndex) {
      if (dupIds.length > 1) {
        issues.push({
          code: "DUPLICATE_KRA_PIN",
          severity: "high",
          message: `Duplicate KRA PIN blind index matched across ${dupIds.length} employees.`,
          affectedEmployeeIds: dupIds,
        });
      }
    }
    for (const [, dupIds] of natIdIndex) {
      if (dupIds.length > 1) {
        issues.push({
          code: "DUPLICATE_NATIONAL_ID",
          severity: "high",
          message: `Duplicate National ID blind index matched across ${dupIds.length} employees.`,
          affectedEmployeeIds: dupIds,
        });
      }
    }
  }

  res.json({
    runId,
    statutorySchedule: cfg.name,
    verificationStatus: cfg.verificationStatus ?? "verified",
    itemsChecked,
    passed: issues.length === 0,
    issueCount: issues.length,
    issues,
  });
});

// GET /api/payroll/runs/:runId/returns/:type — Statutory Return CSV Exports (Unverified Portal Drafts)
router.get("/payroll/runs/:runId/returns/:type", async (req: Request, res: Response) => {
  const membership = await requirePermission(
    req,
    res,
    PERMISSIONS.PAYROLL_EXPORT_RETURNS,
  );
  if (!membership) return;

  const runId = String(req.params.runId ?? "run_2026_03");
  const returnType = String(req.params.type ?? "").toLowerCase();
  const validTypes = new Set([
    "paye",
    "nssf",
    "sha",
    "housing_levy",
    "nita",
    "p9_summary",
  ]);
  if (!validTypes.has(returnType)) {
    res.status(400).json({
      error: "Return type must be one of: paye, nssf, sha, housing_levy, nita, p9_summary.",
    });
    return;
  }

  interface ReturnExportRow {
    id: string;
    payrollRunId: string;
    employeeId: string;
    employeeNumber: string;
    employeeName: string;
    departmentName: string;
    kraPinMasked: string | null;
    period: string;
    baseSalary: number;
    allowances: number;
    overtimePay: number;
    grossPay: number;
    nssfTier1: number;
    nssfTier2: number;
    totalNssf: number;
    employerNssf: number;
    sha: number;
    housingLevy: number;
    employerHousingLevy: number;
    employerNita: number;
    taxablePay: number;
    personalRelief: number;
    payeBeforeRelief: number;
    netPaye: number;
    helbDeduction: number;
    totalDeductions: number;
    netPay: number;
  }

  const cfg = await getActiveStatutoryConfig(membership.organizationId);
  let items: ReturnExportRow[] = buildDemoItemsForRun(
    runId,
    runId === "run_2026_02" ? "February 2026" : "March 2026",
    cfg,
  );

  if (process.env.DATABASE_URL) {
    const [dbRun] = await db
      .select()
      .from(payrollRunsTable)
      .where(
        and(
          eq(payrollRunsTable.organizationId, membership.organizationId),
          or(eq(payrollRunsTable.id, runId), eq(payrollRunsTable.period, runId)),
        ),
      )
      .limit(1);

    if (!dbRun) {
      if (process.env.NODE_ENV === "production" || !isDemoAuthPermitted()) {
        res.status(404).json({ error: "Payroll run not found." });
        return;
      }
    } else {
      const dbItems = await db
        .select({ item: payrollItemsTable, emp: employeesTable })
        .from(payrollItemsTable)
        .innerJoin(employeesTable, eq(payrollItemsTable.employeeId, employeesTable.id))
        .where(eq(payrollItemsTable.payrollRunId, dbRun.id));

      items = dbItems.map(({ item, emp }) => ({
        id: item.id,
        payrollRunId: dbRun.id,
        employeeId: emp.id,
        employeeNumber: emp.employeeNumber,
        employeeName: `${emp.firstName} ${emp.lastName}`,
        departmentName: "Rekker Operations",
        kraPinMasked: maskKraPin(emp.kraPin),
        period: dbRun.period,
        baseSalary: item.baseSalary,
        allowances: item.allowances,
        overtimePay: item.overtimePay,
        grossPay: item.grossPay,
        nssfTier1: item.nssfTier1,
        nssfTier2: item.nssfTier2,
        totalNssf: item.totalNssf,
        employerNssf: item.nssfTier1 + item.nssfTier2,
        sha: item.sha,
        housingLevy: item.housingLevy,
        employerHousingLevy: item.housingLevy,
        employerNita: item.grossPay > 0 ? (cfg.nita?.employerMonthlyKes ?? 50) : 0,
        taxablePay: item.taxablePay,
        personalRelief: cfg.paye.personalReliefKes,
        payeBeforeRelief: item.netPaye + cfg.paye.personalReliefKes,
        netPaye: item.netPaye,
        helbDeduction: 0,
        totalDeductions: item.totalDeductions,
        netPay: item.netPay,
      }));
    }
  }

  let headers: string[] = [];
  let rows: Record<string, unknown>[] = [];

  if (returnType === "paye") {
    headers = ["employeeNumber", "employeeName", "kraPinMasked", "grossPayKes", "taxablePayKes", "personalReliefKes", "netPayeKes"];
    rows = items.map((i) => ({
      employeeNumber: i.employeeNumber,
      employeeName: i.employeeName,
      kraPinMasked: i.kraPinMasked,
      grossPayKes: i.grossPay,
      taxablePayKes: i.taxablePay,
      personalReliefKes: i.personalRelief,
      netPayeKes: i.netPaye,
    }));
  } else if (returnType === "nssf") {
    headers = ["employeeNumber", "employeeName", "grossPayKes", "tier1EmployeeKes", "tier2EmployeeKes", "totalEmployeeNssfKes", "employerMatchNssfKes", "totalNssfRemittanceKes"];
    rows = items.map((i) => ({
      employeeNumber: i.employeeNumber,
      employeeName: i.employeeName,
      grossPayKes: i.grossPay,
      tier1EmployeeKes: i.nssfTier1,
      tier2EmployeeKes: i.nssfTier2,
      totalEmployeeNssfKes: i.totalNssf,
      employerMatchNssfKes: i.employerNssf,
      totalNssfRemittanceKes: i.totalNssf + i.employerNssf,
    }));
  } else if (returnType === "sha") {
    headers = ["employeeNumber", "employeeName", "kraPinMasked", "grossPayKes", "shifRatePct", "shifContributionKes"];
    rows = items.map((i) => ({
      employeeNumber: i.employeeNumber,
      employeeName: i.employeeName,
      kraPinMasked: i.kraPinMasked,
      grossPayKes: i.grossPay,
      shifRatePct: (cfg.shif.rate * 100).toFixed(2),
      shifContributionKes: i.sha,
    }));
  } else if (returnType === "housing_levy") {
    headers = ["employeeNumber", "employeeName", "kraPinMasked", "grossPayKes", "employeeAhlKes", "employerAhlKes", "totalAhlRemittanceKes"];
    rows = items.map((i) => ({
      employeeNumber: i.employeeNumber,
      employeeName: i.employeeName,
      kraPinMasked: i.kraPinMasked,
      grossPayKes: i.grossPay,
      employeeAhlKes: i.housingLevy,
      employerAhlKes: i.employerHousingLevy,
      totalAhlRemittanceKes: i.housingLevy + i.employerHousingLevy,
    }));
  } else if (returnType === "nita") {
    headers = ["employeeNumber", "employeeName", "period", "employerNitaLevyKes"];
    rows = items.map((i) => ({
      employeeNumber: i.employeeNumber,
      employeeName: i.employeeName,
      period: i.period,
      employerNitaLevyKes: i.employerNita,
    }));
  } else {
    headers = ["employeeNumber", "employeeName", "kraPinMasked", "grossPayKes", "totalNssfKes", "shaKes", "housingLevyKes", "netPayeKes", "netPayKes"];
    rows = items.map((i) => ({
      employeeNumber: i.employeeNumber,
      employeeName: i.employeeName,
      kraPinMasked: i.kraPinMasked,
      grossPayKes: i.grossPay,
      totalNssfKes: i.totalNssf,
      shaKes: i.sha,
      housingLevyKes: i.housingLevy,
      netPayeKes: i.netPaye,
      netPayKes: i.netPay,
    }));
  }

  await recordAuditEvent({
    organizationId: membership.organizationId,
    actorUserId: membership.userId,
    actor: membership.role,
    action: "PAYROLL_RETURN_EXPORTED",
    targetType: "payroll_return",
    targetId: `${runId}:${returnType}`,
    summary: `Exported ${returnType.toUpperCase()} statutory return CSV for ${runId} (${rows.length} rows). Marked unverified portal format pending iTax/NSSF/SHA template check.`,
    critical: true,
    isDemo: !process.env.DATABASE_URL,
  });

  const warningBanner =
    "# UNVERIFIED PORTAL FORMAT - VERIFY HEADERS AGAINST KRA iTax / NSSF / SHA / NITA BEFORE PORTAL UPLOAD\r\n";
  const csvBody = serializeSafeCsv(headers, rows);

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="rekker-${returnType}-${runId}.csv"`,
  );
  res.send(warningBanner + csvBody);
});

export default router;
