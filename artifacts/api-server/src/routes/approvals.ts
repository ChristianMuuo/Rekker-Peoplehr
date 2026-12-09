import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  employeesTable,
  expensesTable,
  leaveRequestsTable,
  onboardingTasksTable,
  payrollRunsTable,
  workflowDecisionsTable,
} from "@workspace/db";
import { decideAiApproval, listAiApprovals } from "../ai/tools";
import { recordAuditEvent } from "../lib/auditService";
import { sanitizeText } from "../lib/security";
import {
  ensureMembership,
  PEOPLEOS_ROLES,
  requireRoles,
} from "../middlewares/peopleosAccess";
import {
  decidePersistedAttendanceCorrection,
  listPersistedAttendanceCorrections,
} from "../services/workCalendarService";
import { ATTENDANCE_RECORDS } from "./attendance";
import { DEMO_EXPENSES, executeExpenseDecision } from "./expenses";
import { DEMO_LEAVE_STORE } from "./leave";
import { DEMO_LIFECYCLE_TASKS } from "./onboarding";
import { DEMO_PAYROLL_RUNS } from "./payroll";
import { CANDIDATES } from "./recruitment";

const router: IRouter = Router();

export type UnifiedApprovalCategory =
  | "leave"
  | "payroll"
  | "expense"
  | "attendance_correction"
  | "recruitment_offer"
  | "lifecycle_task"
  | "ai_proposal";

export interface UnifiedApprovalItem {
  id: string;
  category: UnifiedApprovalCategory;
  title: string;
  requester: string;
  employeeName: string;
  department: string;
  impactSummary: string;
  priority: "normal" | "high" | "critical";
  currentStage: string;
  submittedAt: string;
  canApprove: boolean;
  allowedActions: string[];
  href: string;
  previousDecisions: Array<{
    stage: string;
    decision: string;
    actorRole: string;
    comment: string | null;
    decidedAt: string;
  }>;
}

const DEMO_WORKFLOW_DECISIONS: Array<{
  id: string;
  organizationId: string;
  category: string;
  entityId: string;
  stage: string;
  decision: string;
  actorUserId: string;
  actorRole: string;
  delegatedToUserId: string | null;
  comment: string | null;
  decidedAt: string;
}> = [];

const hrAndAdminRoles: readonly string[] = [
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.hrDirector,
  PEOPLEOS_ROLES.hrManager,
  PEOPLEOS_ROLES.systemAdmin,
];

const financeRoles: readonly string[] = [
  PEOPLEOS_ROLES.financeManager,
  PEOPLEOS_ROLES.payrollOfficer,
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.hrDirector,
  PEOPLEOS_ROLES.systemAdmin,
];

const managerRoles: readonly string[] = [
  ...hrAndAdminRoles,
  PEOPLEOS_ROLES.departmentManager,
  PEOPLEOS_ROLES.productionSupervisor,
  PEOPLEOS_ROLES.warehouseSupervisor,
  PEOPLEOS_ROLES.salesManager,
];

async function persistWorkflowDecision(params: {
  organizationId: string;
  category: string;
  entityId: string;
  stage: string;
  decision: string;
  actorUserId: string;
  actorRole: string;
  delegatedToUserId?: string | null;
  comment?: string | null;
}) {
  const now = new Date();
  if (!process.env.DATABASE_URL) {
    DEMO_WORKFLOW_DECISIONS.unshift({
      id: `wfd-${crypto.randomUUID().slice(0, 8)}`,
      organizationId: params.organizationId,
      category: params.category,
      entityId: params.entityId,
      stage: params.stage,
      decision: params.decision,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      delegatedToUserId: params.delegatedToUserId ?? null,
      comment: params.comment ?? null,
      decidedAt: now.toISOString(),
    });
    return;
  }

  await db.insert(workflowDecisionsTable).values({
    organizationId: params.organizationId,
    category: params.category,
    entityId: params.entityId,
    stage: params.stage,
    decision: params.decision,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    delegatedToUserId: params.delegatedToUserId ?? null,
    comment: params.comment ?? null,
  });
}

// GET /api/approvals/inbox — Unified Role-Scoped Enterprise Approvals Inbox
router.get("/approvals/inbox", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const isHr = hrAndAdminRoles.includes(membership.role);
  const isFinance = financeRoles.includes(membership.role);
  const isManager = managerRoles.includes(membership.role);

  if (!isManager && !isFinance) {
    res.json({ items: [], total: 0, countsByCategory: {} });
    return;
  }

  const decisionsList = !process.env.DATABASE_URL
    ? DEMO_WORKFLOW_DECISIONS.filter((d) => d.organizationId === membership.organizationId)
    : (
        await db
          .select()
          .from(workflowDecisionsTable)
          .where(eq(workflowDecisionsTable.organizationId, membership.organizationId))
          .orderBy(desc(workflowDecisionsTable.decidedAt))
      ).map((d) => ({
        ...d,
        decidedAt: d.decidedAt.toISOString(),
      }));

  const decisionsFor = (category: string, entityId: string) =>
    decisionsList
      .filter((d) => d.category === category && d.entityId === entityId)
      .map((d) => ({
        stage: d.stage,
        decision: d.decision,
        actorRole: d.actorRole,
        comment: d.comment,
        decidedAt: d.decidedAt,
      }));

  const items: UnifiedApprovalItem[] = [];

  // 1. Leave requests
  const leaves = !process.env.DATABASE_URL
    ? DEMO_LEAVE_STORE.filter((l) => l.status === "pending")
    : await db
        .select()
        .from(leaveRequestsTable)
        .where(
          and(
            eq(leaveRequestsTable.organizationId, membership.organizationId),
            eq(leaveRequestsTable.status, "pending"),
          ),
        );

  for (const l of leaves) {
    const canDecide = !membership.employeeId || l.employeeId !== membership.employeeId;
    items.push({
      id: l.id,
      category: "leave",
      title: `${l.leaveType} leave · ${l.days} day(s)`,
      requester: "employeeName" in l ? l.employeeName : l.employeeId,
      employeeName: "employeeName" in l ? l.employeeName : l.employeeId,
      department: "Workforce",
      impactSummary: `${l.days} day(s)`,
      priority: "normal",
      currentStage: "manager_or_hr_approval",
      submittedAt: l.submittedAt instanceof Date ? l.submittedAt.toISOString() : String(l.submittedAt),
      canApprove: canDecide,
      allowedActions: canDecide ? ["approve", "reject", "request_changes", "delegate"] : ["view"],
      href: "/leave",
      previousDecisions: decisionsFor("leave", l.id),
    });
  }

  // 2. Payroll runs awaiting approval (Finance & Executive HR roles)
  if (isFinance) {
    const runs = !process.env.DATABASE_URL
      ? DEMO_PAYROLL_RUNS.filter(
          (r) =>
            r.organizationId === membership.organizationId &&
            (r.status === "reviewed" || r.status === "draft"),
        )
      : await db
          .select()
          .from(payrollRunsTable)
          .where(
            and(
              eq(payrollRunsTable.organizationId, membership.organizationId),
              eq(payrollRunsTable.status, "reviewed"),
            ),
          );

    for (const r of runs) {
      const canDecide = r.createdByUserId !== membership.userId;
      items.push({
        id: r.id,
        category: "payroll",
        title: `Payroll Run Approval · ${r.period}`,
        requester: r.createdByUserId ?? "Payroll Preparer",
        employeeName: "All Active Employees",
        department: "Finance & Payroll",
        impactSummary: `Gross KES ${r.totalGross.toLocaleString()} · Net KES ${r.totalNet.toLocaleString()}`,
        priority: "critical",
        currentStage: "finance_signoff",
        submittedAt: new Date().toISOString(),
        canApprove: canDecide,
        allowedActions: canDecide ? ["approve", "reject", "escalate"] : ["view_only_maker_checker"],
        href: "/payroll",
        previousDecisions: decisionsFor("payroll", r.id),
      });
    }
  }

  // 3. Expense claims pending approval OR Finance reimbursement
  const expenses = !process.env.DATABASE_URL
    ? DEMO_EXPENSES.filter(
        (e) =>
          e.organizationId === membership.organizationId &&
          (e.status === "pending" || (isFinance && e.status === "approved")),
      )
    : await db
        .select()
        .from(expensesTable)
        .where(eq(expensesTable.organizationId, membership.organizationId));

  for (const e of expenses) {
    if (e.status !== "pending" && !(isFinance && e.status === "approved")) continue;
    const canDecide = !membership.employeeId || e.employeeId !== membership.employeeId;
    items.push({
      id: e.id,
      category: "expense",
      title: e.title,
      requester: "employeeName" in e ? e.employeeName : e.employeeId,
      employeeName: "employeeName" in e ? e.employeeName : e.employeeId,
      department: e.category,
      impactSummary: `KES ${e.amountKes.toLocaleString()}`,
      priority: e.amountKes >= 25000 ? "high" : "normal",
      currentStage: e.status === "pending" ? "manager_approval" : "finance_reimbursement",
      submittedAt: e.createdAt instanceof Date ? e.createdAt.toISOString() : String(e.createdAt),
      canApprove: canDecide,
      allowedActions: canDecide
        ? e.status === "pending"
          ? ["approve", "reject", "request_changes"]
          : ["reimburse"]
        : ["view"],
      href: "/expenses",
      previousDecisions: decisionsFor("expense", e.id),
    });
  }

  // 4. Attendance corrections
  const corrections = await listPersistedAttendanceCorrections(membership.organizationId, null);
  for (const c of corrections.filter((x) => x.status === "pending")) {
    items.push({
      id: c.id,
      category: "attendance_correction",
      title: `Time Correction · ${c.date}`,
      requester: c.employeeId,
      employeeName: c.employeeId,
      department: "Operations",
      impactSummary: `${c.requestedClockIn} - ${c.requestedClockOut ?? "open"}`,
      priority: "normal",
      currentStage: "supervisor_approval",
      submittedAt:
        c.createdAt instanceof Date
          ? c.createdAt.toISOString()
          : new Date().toISOString(),
      canApprove: true,
      allowedActions: ["approve", "reject"],
      href: "/attendance",
      previousDecisions: decisionsFor("attendance_correction", c.id),
    });
  }

  // 5. Recruitment offers & HR/AI proposals (HR/Admin scoped)
  if (isHr) {
    for (const cand of CANDIDATES.filter(
      (c) => c.organizationId === membership.organizationId && c.stage === "offer",
    )) {
      items.push({
        id: cand.id,
        category: "recruitment_offer",
        title: `Offer Signoff · ${cand.fullName} (${cand.jobTitle})`,
        requester: "Recruitment Team",
        employeeName: cand.fullName,
        department: "Talent Acquisition",
        impactSummary: `Match ${cand.matchScore}%`,
        priority: "high",
        currentStage: "hr_offer_approval",
        submittedAt: cand.appliedDate,
        canApprove: true,
        allowedActions: ["approve", "reject", "request_changes"],
        href: "/recruitment",
        previousDecisions: decisionsFor("recruitment_offer", cand.id),
      });
    }

    const aiProps = await listAiApprovals(membership.organizationId);
    for (const p of aiProps.filter((a) => a.status === "pending")) {
      const canDecide = p.requestedByUserId !== membership.userId;
      items.push({
        id: p.id,
        category: "ai_proposal",
        title: `AI Proposal · ${p.proposedAction}`,
        requester: p.agentRole,
        employeeName: p.targetId,
        department: "AI Governance",
        impactSummary: p.rationale,
        priority: "high",
        currentStage: "human_in_the_loop",
        submittedAt: p.createdAt,
        canApprove: canDecide,
        allowedActions: canDecide ? ["approve", "reject", "escalate"] : ["view_only_maker_checker"],
        href: "/agent-hub",
        previousDecisions: decisionsFor("ai_proposal", p.id),
      });
    }

    const tasks = !process.env.DATABASE_URL
      ? DEMO_LIFECYCLE_TASKS.filter(
          (t) => t.organizationId === membership.organizationId && !t.completed,
        )
      : await db
          .select()
          .from(onboardingTasksTable)
          .where(
            and(
              eq(onboardingTasksTable.organizationId, membership.organizationId),
              eq(onboardingTasksTable.completed, false),
            ),
          );

    for (const t of tasks.slice(0, 10)) {
      items.push({
        id: t.id,
        category: "lifecycle_task",
        title: t.title,
        requester: t.assigneeRole,
        employeeName: "employeeName" in t ? t.employeeName : t.employeeId,
        department: t.category,
        impactSummary: `${t.workflowType} · due ${t.dueDate}`,
        priority: "normal",
        currentStage: t.workflowType,
        submittedAt: t.dueDate,
        canApprove: true,
        allowedActions: ["approve", "delegate"],
        href: "/onboarding",
        previousDecisions: decisionsFor("lifecycle_task", t.id),
      });
    }
  }

  const countsByCategory: Record<string, number> = {};
  for (const item of items) {
    countsByCategory[item.category] = (countsByCategory[item.category] ?? 0) + 1;
  }

  res.json({
    items,
    total: items.length,
    countsByCategory,
    employeeCountHint: !process.env.DATABASE_URL
      ? undefined
      : (await db.select({ id: employeesTable.id }).from(employeesTable).where(eq(employeesTable.organizationId, membership.organizationId))).length,
  });
});

// POST /api/approvals/inbox/:category/:itemId/decision
router.post("/approvals/inbox/:category/:itemId/decision", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, [...managerRoles, ...financeRoles]);
  if (!membership) return;

  const category = String(req.params.category ?? "") as UnifiedApprovalCategory;
  const itemId = String(req.params.itemId ?? "");
  const rawAction =
    typeof req.body?.action === "string"
      ? req.body.action
      : typeof req.body?.decision === "string"
        ? req.body.decision
        : "";
  const action = rawAction.trim();
  const comment = typeof req.body?.comment === "string" ? sanitizeText(req.body.comment, 300) : null;
  const delegatedToUserId =
    typeof req.body?.delegatedToUserId === "string" ? req.body.delegatedToUserId.trim() : null;

  if (
    !["approve", "reject", "request_changes", "delegate", "escalate", "reimburse"].includes(
      action,
    )
  ) {
    res.status(400).json({
      error: "Action must be approve, reject, request_changes, delegate, escalate, or reimburse.",
    });
    return;
  }

  if (action === "delegate" && !delegatedToUserId) {
    res.status(400).json({ error: "delegatedToUserId is required when delegating an approval." });
    return;
  }

  let entityResult: unknown = undefined;
  if (category === "expense") {
    if (!["approve", "reject", "reimburse"].includes(action)) {
      res.status(400).json({ error: "Expense workflow action must be approve, reject, or reimburse." });
      return;
    }
    const expOutcome = await executeExpenseDecision({
      membership,
      expenseId: itemId,
      decision: action,
      comment,
      paymentReference: req.body?.paymentReference,
      paymentChannel: req.body?.paymentChannel,
      correlationId: req.correlationId,
    });
    if (!expOutcome.ok) {
      res.status(expOutcome.statusCode).json({
        error: expOutcome.error,
        ...(expOutcome.code ? { code: expOutcome.code } : {}),
      });
      return;
    }
    entityResult = expOutcome.item;
  }

  if (category === "attendance_correction" && (action === "approve" || action === "reject")) {
    const corrOutcome = await decidePersistedAttendanceCorrection({
      organizationId: membership.organizationId,
      correctionId: itemId,
      reviewerUserId: membership.userId,
      reviewerName: membership.role,
      decision: action === "approve" ? "approved" : "rejected",
      comment: comment ?? undefined,
      demoAttendance: ATTENDANCE_RECORDS,
    });
    if (!corrOutcome.ok) {
      res.status(corrOutcome.statusCode).json({ error: corrOutcome.error });
      return;
    }
    entityResult = corrOutcome.correction;
  }

  if (category === "ai_proposal" && (action === "approve" || action === "reject")) {
    const result = await decideAiApproval({
      organizationId: membership.organizationId,
      approvalId: itemId,
      deciderUserId: membership.userId,
      deciderRole: membership.role,
      decision: action,
      comment: comment ?? undefined,
    });
    if (!result) {
      res.status(404).json({ error: "AI approval proposal not found or self-approval prohibited." });
      return;
    }
    entityResult = result;
  }

  await persistWorkflowDecision({
    organizationId: membership.organizationId,
    category,
    entityId: itemId,
    stage: "unified_inbox",
    decision: action,
    actorUserId: membership.userId,
    actorRole: membership.role,
    delegatedToUserId,
    comment,
  });

  await recordAuditEvent({
    organizationId: membership.organizationId,
    actorUserId: membership.userId,
    actor: membership.role,
    action: `WORKFLOW_${action.toUpperCase()}`,
    targetType: category,
    targetId: itemId,
    summary: `Recorded workflow decision "${action}" for ${category}:${itemId}${comment ? ` — ${comment}` : ""}.`,
    correlationId: req.correlationId,
    critical: action === "approve" || action === "reject" || action === "reimburse",
  });

  res.json({
    recorded: true,
    category,
    itemId,
    action,
    delegatedToUserId,
    comment,
    result: entityResult,
    decidedBy: membership.userId,
    decidedAt: new Date().toISOString(),
  });
});

export default router;
