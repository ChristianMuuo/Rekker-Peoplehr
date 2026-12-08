import crypto from "node:crypto";
import { demoDate, demoDateTime } from "../lib/demoDateOffset";
import { and, desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { db, expensesTable, type MembershipRecord } from "@workspace/db";
import { recordAuditEvent } from "../lib/auditService";
import { assertSafeDocumentUpload, sanitizeText } from "../lib/security";
import {
  ensureMembership,
  PEOPLEOS_ROLES,
  requireRoles,
} from "../middlewares/peopleosAccess";
import { DEMO_EMPLOYEES_LIST } from "./peopleos";

const router: IRouter = Router();

const approverRoles: readonly string[] = [
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.hrManager,
  PEOPLEOS_ROLES.systemAdmin,
  PEOPLEOS_ROLES.payrollOfficer,
  PEOPLEOS_ROLES.financeManager,
  PEOPLEOS_ROLES.departmentManager,
];

const financeReimburseRoles: readonly string[] = [
  PEOPLEOS_ROLES.financeManager,
  PEOPLEOS_ROLES.payrollOfficer,
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.systemAdmin,
];

const VALID_PAYMENT_CHANNELS = new Set([
  "mpesa_b2c",
  "bank_eft",
  "rtgs",
  "petty_cash",
]);

interface DemoExpense {
  id: string;
  organizationId: string;
  employeeId: string;
  employeeName: string;
  title: string;
  category: string;
  amountKes: number;
  incurredDate: string;
  receiptReference: string | null;
  notes: string | null;
  status: "pending" | "approved" | "rejected" | "reimbursed";
  approverUserId: string | null;
  decisionComment: string | null;
  decidedAt: string | null;
  paymentReference: string | null;
  paymentChannel: string | null;
  paidByUserId: string | null;
  paidAt: string | null;
  receiptAttachmentJson: string | null;
  createdAt: string;
}

export const DEMO_EXPENSES: DemoExpense[] = [
  {
    id: "exp-001",
    organizationId: "rekker-demo",
    employeeId: "10000000-0000-4000-8000-000000000003",
    employeeName: "Juma Omondi",
    title: "Nakuru Cold-Chain Distributor Audit Travel & Fuel",
    category: "Travel & Fleet",
    amountKes: 14800,
    incurredDate: demoDate(-4),
    receiptReference: "KRA-ETR-991827",
    notes: "Overnight route audit across Nakuru & Naivasha hubs.",
    status: "pending",
    approverUserId: null,
    decisionComment: null,
    decidedAt: null,
    paymentReference: null,
    paymentChannel: null,
    paidByUserId: null,
    paidAt: null,
    receiptAttachmentJson: null,
    createdAt: demoDateTime(-4, "15:10:00"),
  },
  {
    id: "exp-002",
    organizationId: "rekker-demo",
    employeeId: "10000000-0000-4000-8000-000000000005",
    employeeName: "Brenda Mutheu",
    title: "Trade Activation POS Display Print Materials",
    category: "Commercial Marketing",
    amountKes: 28500,
    incurredDate: demoDate(-10),
    receiptReference: `INV-${new Date().getUTCFullYear()}-441`,
    notes: "Nairobi Westlands retail distributor launch kits.",
    status: "approved",
    approverUserId: "user_demo_admin_01",
    decisionComment: "Approved within brand activation budget.",
    decidedAt: demoDateTime(-9, "10:20:00"),
    paymentReference: null,
    paymentChannel: null,
    paidByUserId: null,
    paidAt: null,
    receiptAttachmentJson: null,
    createdAt: demoDateTime(-10, "11:00:00"),
  },
  {
    id: "exp-003",
    organizationId: "rekker-demo",
    employeeId: "10000000-0000-4000-8000-000000000001",
    employeeName: "Achieng Odhiambo",
    title: "Filling Line Calibration Reagents & Test Consumables",
    category: "Operations & Lab",
    amountKes: 18400,
    incurredDate: demoDate(-2),
    receiptReference: "KRA-ETR-774910",
    notes: "Emergency pH buffer calibration standards for Line B.",
    status: "pending",
    approverUserId: null,
    decisionComment: null,
    decidedAt: null,
    paymentReference: null,
    paymentChannel: null,
    paidByUserId: null,
    paidAt: null,
    receiptAttachmentJson: null,
    createdAt: demoDateTime(-2, "08:30:00"),
  },
];

// GET /api/expenses
router.get("/expenses", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const isPrivileged = approverRoles.includes(membership.role as any);

  if (!process.env.DATABASE_URL) {
    let items = DEMO_EXPENSES.filter(
      (e) => e.organizationId === membership.organizationId,
    );
    if (!isPrivileged && membership.employeeId) {
      items = items.filter((e) => e.employeeId === membership.employeeId);
    }
    res.json({ items, total: items.length });
    return;
  }

  const rows = await db
    .select()
    .from(expensesTable)
    .where(eq(expensesTable.organizationId, membership.organizationId))
    .orderBy(desc(expensesTable.createdAt));

  const filtered =
    !isPrivileged && membership.employeeId
      ? rows.filter((r) => r.employeeId === membership.employeeId)
      : rows;

  res.json({ items: filtered, total: filtered.length });
});

// POST /api/expenses
router.post("/expenses", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const { title, category, amountKes, incurredDate, receiptReference, notes, employeeId, receiptAttachment } =
    req.body ?? {};
  const cleanTitle = sanitizeText(title, 180);
  const cleanCategory = sanitizeText(category || "Operations", 80);
  const amount = Math.round(Number(amountKes));

  if (!cleanTitle || !Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: "Expense title and positive amountKes are required." });
    return;
  }

  let validatedAttachmentJson: string | null = null;
  if (receiptAttachment && typeof receiptAttachment === "object") {
    const att = receiptAttachment as {
      fileName?: unknown;
      mimeType?: unknown;
      sizeBytes?: unknown;
      base64Sample?: unknown;
    };
    const fileCheck = assertSafeDocumentUpload({
      fileName: typeof att.fileName === "string" ? att.fileName : "",
      mimeType: typeof att.mimeType === "string" ? att.mimeType : undefined,
      sizeBytes: typeof att.sizeBytes === "number" ? att.sizeBytes : undefined,
      base64Sample: typeof att.base64Sample === "string" ? att.base64Sample : undefined,
    });
    if (!fileCheck.ok) {
      res.status(400).json({ error: fileCheck.error, code: "INVALID_RECEIPT_FILE" });
      return;
    }
    validatedAttachmentJson = JSON.stringify({
      fileName: fileCheck.safeName,
      mimeType: att.mimeType ?? null,
      sizeBytes: att.sizeBytes ?? null,
    });
  }

  const isApprover = approverRoles.includes(membership.role);
  const requestedEmpId =
    typeof employeeId === "string" && employeeId.trim() ? employeeId.trim() : null;
  if (requestedEmpId && requestedEmpId !== membership.employeeId && !isApprover) {
    res.status(403).json({ error: "Cannot submit expense claims on behalf of another employee." });
    return;
  }
  const targetEmpId =
    isApprover && requestedEmpId ? requestedEmpId : membership.employeeId;
  if (!targetEmpId) {
    res.status(403).json({ error: "Account is not linked to an employee record." });
    return;
  }

  const emp = DEMO_EMPLOYEES_LIST.find((e) => e.id === targetEmpId);
  const empName = emp ? `${emp.firstName} ${emp.lastName}` : "Teammate";

  if (!process.env.DATABASE_URL) {
    const newExp: DemoExpense = {
      id: `exp-${crypto.randomUUID().slice(0, 8)}`,
      organizationId: membership.organizationId,
      employeeId: targetEmpId,
      employeeName: empName,
      title: cleanTitle,
      category: cleanCategory,
      amountKes: amount,
      incurredDate: String(incurredDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
      receiptReference: receiptReference ? sanitizeText(receiptReference, 80) : null,
      notes: notes ? sanitizeText(notes, 400) : null,
      status: "pending",
      approverUserId: null,
      decisionComment: null,
      decidedAt: null,
      paymentReference: null,
      paymentChannel: null,
      paidByUserId: null,
      paidAt: null,
      receiptAttachmentJson: validatedAttachmentJson,
      createdAt: new Date().toISOString(),
    };
    DEMO_EXPENSES.unshift(newExp);
    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "EXPENSE_SUBMITTED",
      targetType: "expense",
      targetId: newExp.id,
      summary: `Expense claim "${cleanTitle}" (KES ${amount.toLocaleString()}) submitted.`,
      isDemo: true,
    });
    res.status(201).json(newExp);
    return;
  }

  const [created] = await db
    .insert(expensesTable)
    .values({
      organizationId: membership.organizationId,
      employeeId: targetEmpId,
      title: cleanTitle,
      category: cleanCategory,
      amountKes: amount,
      incurredDate: String(incurredDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
      receiptReference: receiptReference ? sanitizeText(receiptReference, 80) : null,
      notes: notes ? sanitizeText(notes, 400) : null,
      receiptAttachmentJson: validatedAttachmentJson,
      status: "pending",
    })
    .returning();

  await recordAuditEvent({
    organizationId: membership.organizationId,
    actorUserId: membership.userId,
    actor: membership.role,
    action: "EXPENSE_SUBMITTED",
    targetType: "expense",
    targetId: created!.id,
    summary: `Expense claim "${cleanTitle}" (KES ${amount.toLocaleString()}) submitted.`,
  });

  res.status(201).json(created);
});

export async function executeExpenseDecision(params: {
  membership: MembershipRecord;
  expenseId: string;
  decision: string;
  comment?: unknown;
  paymentReference?: unknown;
  paymentChannel?: unknown;
  correlationId?: string;
}): Promise<
  | { ok: true; item: DemoExpense | typeof expensesTable.$inferSelect }
  | { ok: false; statusCode: number; error: string; code?: string }
> {
  const { membership, expenseId, decision, comment, paymentReference, paymentChannel } = params;
  if (!["approve", "reject", "reimburse"].includes(decision)) {
    return {
      ok: false,
      statusCode: 400,
      error: "Decision must be approve, reject, or reimburse.",
    };
  }

  if (decision === "reimburse") {
    if (!financeReimburseRoles.includes(membership.role)) {
      return {
        ok: false,
        statusCode: 403,
        error:
          "Only Finance Manager, Payroll Officer, HR Admin, or System Admin may confirm reimbursement payouts.",
        code: "FINANCE_ROLE_REQUIRED",
      };
    }
    const cleanRef =
      typeof paymentReference === "string" ? sanitizeText(paymentReference, 80) : "";
    const cleanChannel =
      typeof paymentChannel === "string" ? paymentChannel.trim().toLowerCase() : "";
    if (cleanRef.length < 4 || !VALID_PAYMENT_CHANNELS.has(cleanChannel)) {
      return {
        ok: false,
        statusCode: 400,
        error:
          "Reimbursement confirmation requires verified paymentReference (>=4 chars) and paymentChannel (mpesa_b2c, bank_eft, rtgs, petty_cash).",
        code: "PAYMENT_PROOF_REQUIRED",
      };
    }
  }

  const nextStatus =
    decision === "approve"
      ? "approved"
      : decision === "reimburse"
        ? "reimbursed"
        : "rejected";

  if (!process.env.DATABASE_URL) {
    const item = DEMO_EXPENSES.find(
      (e) => e.id === expenseId && e.organizationId === membership.organizationId,
    );
    if (!item) {
      return { ok: false, statusCode: 404, error: "Expense claim not found." };
    }
    if (membership.employeeId && item.employeeId === membership.employeeId) {
      return {
        ok: false,
        statusCode: 403,
        error:
          "Maker-Checker policy violation: You cannot approve or reimburse your own expense claim.",
        code: "MAKER_CHECKER_VIOLATION",
      };
    }
    if (decision === "reimburse" && item.status !== "approved") {
      return {
        ok: false,
        statusCode: 409,
        error: `Cannot reimburse expense in "${item.status}" state; manager/HR approval is required before payment confirmation.`,
        code: "APPROVAL_REQUIRED_BEFORE_PAYMENT",
      };
    }
    item.status = nextStatus;
    if (decision === "reimburse") {
      item.paymentReference = sanitizeText(paymentReference, 80);
      item.paymentChannel = String(paymentChannel).trim().toLowerCase();
      item.paidByUserId = membership.userId;
      item.paidAt = new Date().toISOString();
    } else {
      item.approverUserId = membership.userId;
      item.decidedAt = new Date().toISOString();
    }
    item.decisionComment = comment ? sanitizeText(comment, 240) : item.decisionComment;
    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: `EXPENSE_${nextStatus.toUpperCase()}`,
      targetType: "expense",
      targetId: item.id,
      summary:
        decision === "reimburse"
          ? `Expense "${item.title}" reimbursed via ${item.paymentChannel} (ref: ${item.paymentReference}).`
          : `Expense "${item.title}" marked ${nextStatus}.`,
      correlationId: params.correlationId,
      critical: decision === "reimburse",
      isDemo: true,
    });
    return { ok: true, item };
  }

  const [existing] = await db
    .select()
    .from(expensesTable)
    .where(
      and(
        eq(expensesTable.id, expenseId),
        eq(expensesTable.organizationId, membership.organizationId),
      ),
    )
    .limit(1);

  if (!existing) {
    return { ok: false, statusCode: 404, error: "Expense claim not found." };
  }

  if (membership.employeeId && existing.employeeId === membership.employeeId) {
    return {
      ok: false,
      statusCode: 403,
      error:
        "Maker-Checker policy violation: You cannot approve or reimburse your own expense claim.",
      code: "MAKER_CHECKER_VIOLATION",
    };
  }
  if (decision === "reimburse" && existing.status !== "approved") {
    return {
      ok: false,
      statusCode: 409,
      error: `Cannot reimburse expense in "${existing.status}" state; approval is required before payment confirmation.`,
      code: "APPROVAL_REQUIRED_BEFORE_PAYMENT",
    };
  }

  const updateFields =
    decision === "reimburse"
      ? {
          status: nextStatus,
          paymentReference: sanitizeText(paymentReference, 80),
          paymentChannel: String(paymentChannel).trim().toLowerCase(),
          paidByUserId: membership.userId,
          paidAt: new Date(),
          decisionComment: comment ? sanitizeText(comment, 240) : existing.decisionComment,
        }
      : {
          status: nextStatus,
          approverUserId: membership.userId,
          decisionComment: comment ? sanitizeText(comment, 240) : null,
          decidedAt: new Date(),
        };

  const [updated] = await db
    .update(expensesTable)
    .set(updateFields)
    .where(
      and(
        eq(expensesTable.id, expenseId),
        eq(expensesTable.organizationId, membership.organizationId),
      ),
    )
    .returning();

  if (!updated) {
    return { ok: false, statusCode: 404, error: "Expense claim not found." };
  }

  await recordAuditEvent({
    organizationId: membership.organizationId,
    actorUserId: membership.userId,
    actor: membership.role,
    action: `EXPENSE_${nextStatus.toUpperCase()}`,
    targetType: "expense",
    targetId: updated.id,
    summary:
      decision === "reimburse"
        ? `Expense "${updated.title}" reimbursed via ${updated.paymentChannel} (ref: ${updated.paymentReference}).`
        : `Expense "${updated.title}" marked ${nextStatus}.`,
    correlationId: params.correlationId,
    critical: decision === "reimburse",
  });

  return { ok: true, item: updated };
}

// POST /api/expenses/:expenseId/decision
router.post("/expenses/:expenseId/decision", async (req: Request, res: Response) => {
  const membership = await requireRoles(req, res, approverRoles);
  if (!membership) return;

  const expenseId = String(req.params.expenseId ?? "");
  const { decision, comment, paymentReference, paymentChannel } = req.body ?? {};
  const result = await executeExpenseDecision({
    membership,
    expenseId,
    decision: typeof decision === "string" ? decision : "",
    comment,
    paymentReference,
    paymentChannel,
    correlationId: req.correlationId,
  });

  if (!result.ok) {
    res.status(result.statusCode).json({
      error: result.error,
      ...(result.code ? { code: result.code } : {}),
    });
    return;
  }

  res.json(result.item);
});

export default router;

