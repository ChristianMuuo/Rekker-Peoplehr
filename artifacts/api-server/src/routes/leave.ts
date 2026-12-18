import crypto from "node:crypto";
import { demoDate, demoDateTime } from "../lib/demoDateOffset";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateLeavePolicyBody,
  CreateLeavePolicyResponse,
  CreateLeaveRequestBody,
  CreateLeaveRequestResponse,
  DecideLeaveRequestBody,
  DecideLeaveRequestParams,
  DecideLeaveRequestResponse,
  ListApprovalsResponse,
  ListLeaveBalancesQueryParams,
  ListLeaveBalancesResponse,
  ListLeavePoliciesResponse,
  ListLeaveRequestsQueryParams,
  ListLeaveRequestsResponse,
  UpdateLeavePolicyBody,
  UpdateLeavePolicyParams,
  UpdateLeavePolicyResponse,
} from "@workspace/api-zod";
import {
  auditEventsTable,
  db,
  employeesTable,
  leavePoliciesTable,
  leaveRequestsTable,
} from "@workspace/db";
import { recordAuditEvent } from "../lib/auditService";
import { PERMISSIONS } from "../lib/authorization";
import {
  adviseOnLeaveRequest,
  type LeaveRecommendation,
} from "../lib/leaveAdvisor";
import { findActiveDelegatorForDelegate } from "../services/delegationService";
import {
  daysToHundredths,
  ensureLeaveBalanceInitialized,
  hundredthsToWholeDays,
  listLeaveLedgerEntries,
  postLeaveLedgerTransaction,
  validateKenyaStatutoryLeaveFloor,
} from "../services/leaveLedgerService";
import { DEMO_DEPARTMENTS_LIST, DEMO_EMPLOYEES_LIST } from "./peopleos";
import {
  computeLeaveBreakdown,
  countCalendarWorkingDays,
  deleteOrgHoliday,
  listOrgHolidays,
  resolveEffectiveWorkCalendar,
  upsertOrgHoliday,
} from "../services/workCalendarService";
import {
  ensureMembership,
  getPeopleOsOrganization,
  PEOPLEOS_ROLES,
  requirePermission,
  requireRoles,
} from "../middlewares/peopleosAccess";

const router: IRouter = Router();

export interface DemoLeavePolicyItem {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  entitlementDays: number;
  accrualMethod: "annual" | "monthly";
  active: boolean;
}

// Kenya statutory leave types pre-populated as defaults.
// NEEDS_LEGAL_REVIEW: verify exact entitlements against Employment Act 2007 and any amendments.
export const DEMO_LEAVE_POLICIES: DemoLeavePolicyItem[] = [
  {
    id: "policy-annual",
    organizationId: "rekker-demo",
    code: "annual",
    name: "Annual Leave",
    // Employment Act 2007 s.28: 21 working days after 12 months continuous service
    entitlementDays: 21,
    accrualMethod: "monthly",
    active: true,
  },
  {
    id: "policy-sick",
    organizationId: "rekker-demo",
    code: "sick",
    name: "Sick Leave",
    // Employment Act 2007 s.30: 7 days full pay + 7 days half pay per 12-month period
    // NEEDS_LEGAL_REVIEW: half-pay period handling
    entitlementDays: 14,
    accrualMethod: "annual",
    active: true,
  },
  {
    id: "policy-maternity",
    organizationId: "rekker-demo",
    code: "maternity",
    name: "Maternity Leave",
    // Employment Act 2007 s.29: 3 months full pay
    entitlementDays: 90,
    accrualMethod: "annual",
    active: true,
  },
  {
    id: "policy-paternity",
    organizationId: "rekker-demo",
    code: "paternity",
    name: "Paternity Leave",
    // Employment Act 2007 s.29(8): 2 weeks full pay
    // NEEDS_LEGAL_REVIEW: "2 weeks" = 14 calendar days (employee-protective interpretation)
    entitlementDays: 14,
    accrualMethod: "annual",
    active: true,
  },
  {
    id: "policy-compassionate",
    organizationId: "rekker-demo",
    code: "compassionate",
    name: "Compassionate Leave",
    entitlementDays: 3,
    accrualMethod: "annual",
    active: true,
  },
  {
    id: "policy-unpaid",
    organizationId: "rekker-demo",
    code: "unpaid",
    name: "Unpaid Leave",
    entitlementDays: 30,
    accrualMethod: "annual",
    active: true,
  },
];
const approverRoles: readonly string[] = [
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.hrManager,
  PEOPLEOS_ROLES.systemAdmin,
  PEOPLEOS_ROLES.departmentManager,
];
const adminRoles: readonly string[] = [
  PEOPLEOS_ROLES.hrAdmin,
  PEOPLEOS_ROLES.hrManager,
  PEOPLEOS_ROLES.systemAdmin,
];

export interface DemoLeaveItem {
  id: string;
  employeeId: string;
  employeeName: string;
  leaveType: string;
  startDate: Date;
  endDate: Date;
  days: number;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  approverId: string | null;
  decisionComment: string | null;
  submittedAt: Date;
  decidedAt: Date | null;
  isDemo: boolean;
}

export const DEMO_LEAVE_STORE: DemoLeaveItem[] = [
  {
    id: "leave-001",
    employeeId: "10000000-0000-4000-8000-000000000004",
    employeeName: "Wanjiku Kimani",
    leaveType: "annual",
    startDate: new Date(demoDate(-45)),
    endDate: new Date(demoDate(-33)),
    days: 10,
    reason: "Annual rest and family leave",
    status: "approved",
    approverId: "10000000-0000-4000-8000-000000000007",
    decisionComment: "Approved. Fleet coverage confirmed.",
    submittedAt: new Date(demoDateTime(-60, "08:30:00")),
    decidedAt: new Date(demoDateTime(-59, "10:00:00")),
    isDemo: true,
  },
  {
    id: "leave-002",
    employeeId: "10000000-0000-4000-8000-000000000006",
    employeeName: "Brian Kiprotich",
    leaveType: "annual",
    startDate: new Date(demoDate(5)),
    endDate: new Date(demoDate(12)),
    days: 6,
    reason: "Professional certification exam study period",
    status: "pending",
    approverId: null,
    decisionComment: null,
    submittedAt: new Date(demoDateTime(-3, "11:45:00")),
    decidedAt: null,
    isDemo: true,
  },
  {
    id: "leave-003",
    employeeId: "10000000-0000-4000-8000-000000000002",
    employeeName: "Mwangi Kariuki",
    leaveType: "paternity",
    startDate: new Date(demoDate(14)),
    endDate: new Date(demoDate(27)),
    days: 14,
    reason: "Paternity leave under Employment Act 2007 s.29(8) — 2 weeks full pay",
    status: "pending",
    approverId: null,
    decisionComment: null,
    submittedAt: new Date(demoDateTime(-2, "09:15:00")),
    decidedAt: null,
    isDemo: true,
  },
];

function businessDaysBetween(start: string, end: string): number {
  const cursor = new Date(`${start}T00:00:00.000Z`);
  const final = new Date(`${end}T00:00:00.000Z`);
  let days = 0;
  while (cursor <= final) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

function businessDaysForYear(start: string, end: string, year: number): number {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const clippedStart = start < yearStart ? yearStart : start;
  const clippedEnd = end > yearEnd ? yearEnd : end;
  return clippedStart > clippedEnd
    ? 0
    : businessDaysBetween(clippedStart, clippedEnd);
}

function businessDaysByYear(start: string, end: string): Map<number, number> {
  const days = new Map<number, number>();
  const firstYear = Number(start.slice(0, 4));
  const lastYear = Number(end.slice(0, 4));
  for (let year = firstYear; year <= lastYear; year += 1) {
    days.set(year, businessDaysForYear(start, end, year));
  }
  return days;
}

function accruedDaysForYear(
  policy: { entitlementDays: number; accrualMethod: string },
  year: number,
  asOf: Date,
): number {
  if (year < asOf.getUTCFullYear()) return policy.entitlementDays;
  if (year > asOf.getUTCFullYear()) return 0;
  if (policy.accrualMethod === "monthly") {
    return Math.floor((policy.entitlementDays * (asOf.getUTCMonth() + 1)) / 12);
  }
  return policy.entitlementDays;
}

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

async function serializeRequests(
  organizationId: string,
  requests: (typeof leaveRequestsTable.$inferSelect)[],
) {
  if (!requests.length) return [];
  const employeeIds = [...new Set(requests.map((request) => request.employeeId))];
  const leaveTypes = [...new Set(requests.map((request) => request.leaveType))];
  const [employees, policies] = await Promise.all([
    db
      .select({
        id: employeesTable.id,
        firstName: employeesTable.firstName,
        lastName: employeesTable.lastName,
      })
      .from(employeesTable)
      .where(
        and(
          eq(employeesTable.organizationId, organizationId),
          inArray(employeesTable.id, employeeIds),
        ),
      ),
    db
      .select({ code: leavePoliciesTable.code, name: leavePoliciesTable.name })
      .from(leavePoliciesTable)
      .where(
        and(
          eq(leavePoliciesTable.organizationId, organizationId),
          inArray(leavePoliciesTable.code, leaveTypes),
        ),
      ),
  ]);
  const employeeNames = new Map(
    employees.map((employee) => [
      employee.id,
      `${employee.firstName} ${employee.lastName}`,
    ]),
  );
  const leaveTypeNames = new Map(
    policies.map((policy) => [policy.code, policy.name]),
  );
  return requests.map((request) => ({
    id: request.id,
    employeeId: request.employeeId,
    employeeName: employeeNames.get(request.employeeId) ?? "Employee",
    leaveType: leaveTypeNames.get(request.leaveType) ?? request.leaveType,
    startDate: request.startDate,
    endDate: request.endDate,
    days: request.days,
    reason: request.reason,
    status: request.status,
    approverId: request.approverUserId,
    decisionComment: request.decisionComment,
    submittedAt: request.submittedAt.toISOString(),
    decidedAt: request.decidedAt?.toISOString() ?? null,
    isDemo: request.isDemo,
  }));
}

async function canManageRequest(
  organizationId: string,
  managerEmployeeId: string,
  role: string,
  employeeId: string,
): Promise<boolean> {
  if (adminRoles.includes(role)) return true;
  if (role !== PEOPLEOS_ROLES.departmentManager) return false;
  const [employee] = await db
    .select({ managerId: employeesTable.managerId })
    .from(employeesTable)
    .where(
      and(
        eq(employeesTable.id, employeeId),
        eq(employeesTable.organizationId, organizationId),
      ),
    )
    .limit(1);
  return Boolean(employee && employee.managerId === managerEmployeeId);
}

router.get("/leave-requests", async (req, res): Promise<void> => {
  const query = ListLeaveRequestsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const membership = await ensureMembership(req, res);
  if (!membership) return;
  if (
    membership.role === PEOPLEOS_ROLES.employee &&
    query.data.employeeId &&
    query.data.employeeId !== membership.employeeId
  ) {
    res.status(403).json({ error: "You cannot view leave requests for this employee." });
    return;
  }
  if (!process.env.DATABASE_URL) {
    let items = [...DEMO_LEAVE_STORE];
    if (membership.role === PEOPLEOS_ROLES.employee && membership.employeeId) {
      items = items.filter((r) => r.employeeId === membership.employeeId);
    }
    if (query.data.status) {
      items = items.filter((r) => r.status === query.data.status);
    }
    if (query.data.employeeId) {
      items = items.filter((r) => r.employeeId === query.data.employeeId);
    }
    res.json(ListLeaveRequestsResponse.parse(items));
    return;
  }
  const conditions = [
    eq(leaveRequestsTable.organizationId, membership.organizationId),
  ];
  if (query.data.status) {
    conditions.push(eq(leaveRequestsTable.status, query.data.status));
  }
  if (query.data.employeeId) {
    conditions.push(eq(leaveRequestsTable.employeeId, query.data.employeeId));
  }
  if (membership.role === PEOPLEOS_ROLES.employee) {
    if (!membership.employeeId) {
      res.json(ListLeaveRequestsResponse.parse([]));
      return;
    }
    conditions.push(eq(leaveRequestsTable.employeeId, membership.employeeId));
  } else if (membership.role === PEOPLEOS_ROLES.departmentManager) {
    if (!membership.employeeId) {
      res.json(ListLeaveRequestsResponse.parse([]));
      return;
    }
    const reports = await db
      .select({ id: employeesTable.id })
      .from(employeesTable)
      .where(
        and(
          eq(employeesTable.organizationId, membership.organizationId),
          eq(employeesTable.managerId, membership.employeeId),
        ),
      );
    if (!reports.length) {
      res.json(ListLeaveRequestsResponse.parse([]));
      return;
    }
    conditions.push(
      inArray(
        leaveRequestsTable.employeeId,
        reports.map((employee) => employee.id),
      ),
    );
  }
  const requests = await db
    .select()
    .from(leaveRequestsTable)
    .where(and(...conditions))
    .orderBy(leaveRequestsTable.submittedAt);
  res.json(
    ListLeaveRequestsResponse.parse(
      await serializeRequests(membership.organizationId, requests),
    ),
  );
});

router.get("/leave-policies", async (req, res): Promise<void> => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;
  if (!process.env.DATABASE_URL) {
    let items = DEMO_LEAVE_POLICIES.filter(
      (p) => p.organizationId === membership.organizationId,
    );
    if (!adminRoles.includes(membership.role)) {
      items = items.filter((p) => p.active);
    }
    res.json(
      ListLeavePoliciesResponse.parse(
        items
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((policy) => ({
            id: policy.id,
            code: policy.code,
            name: policy.name,
            entitlementDays: policy.entitlementDays,
            accrualMethod: policy.accrualMethod,
            active: policy.active,
          })),
      ),
    );
    return;
  }
  const conditions = [
    eq(leavePoliciesTable.organizationId, membership.organizationId),
  ];
  if (!adminRoles.includes(membership.role)) {
    conditions.push(eq(leavePoliciesTable.active, true));
  }
  const policies = await db
    .select()
    .from(leavePoliciesTable)
    .where(and(...conditions))
    .orderBy(leavePoliciesTable.name);
  res.json(
    ListLeavePoliciesResponse.parse(
      policies.map((policy) => ({
        id: policy.id,
        code: policy.code,
        name: policy.name,
        entitlementDays: policy.entitlementDays,
        accrualMethod: policy.accrualMethod,
        active: policy.active,
      })),
    ),
  );
});

router.post("/leave-policies", async (req, res): Promise<void> => {
  const membership = await requireRoles(req, res, adminRoles);
  if (!membership) return;
  const body = CreateLeavePolicyBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const name = body.data.name.trim();
  const code = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64)
    .replace(/-$/g, "");
  if (!code) {
    res.status(400).json({ error: "Enter a leave type name with letters or numbers." });
    return;
  }
  const organization = await getPeopleOsOrganization(membership.organizationId);
  if (!organization) {
    res.status(503).json({ error: "PeopleOS organization is not initialized." });
    return;
  }
  if (!process.env.DATABASE_URL) {
    const existing = DEMO_LEAVE_POLICIES.find(
      (p) => p.organizationId === membership.organizationId && p.code === code,
    );
    if (existing) {
      res.status(409).json({ error: "A leave type with this name already exists." });
      return;
    }
    const created: DemoLeavePolicyItem = {
      id: crypto.randomUUID(),
      organizationId: membership.organizationId,
      code,
      name,
      entitlementDays: body.data.entitlementDays,
      accrualMethod: body.data.accrualMethod,
      active: true,
    };
    DEMO_LEAVE_POLICIES.push(created);
    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "leave_policy_created",
      targetType: "leave_policy",
      targetId: created.id,
      summary: `The ${name} leave policy was created.`,
      isDemo: organization.isDemo,
    });
    res.status(201).json(
      CreateLeavePolicyResponse.parse({
        id: created.id,
        code: created.code,
        name: created.name,
        entitlementDays: created.entitlementDays,
        accrualMethod: created.accrualMethod,
        active: created.active,
      }),
    );
    return;
  }
  const [existing] = await db
    .select({ id: leavePoliciesTable.id })
    .from(leavePoliciesTable)
    .where(
      and(
        eq(leavePoliciesTable.organizationId, membership.organizationId),
        eq(leavePoliciesTable.code, code),
      ),
    )
    .limit(1);
  if (existing) {
    res.status(409).json({ error: "A leave type with this name already exists." });
    return;
  }
  const policy = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(leavePoliciesTable)
      .values({
        organizationId: membership.organizationId,
        code,
        name,
        entitlementDays: body.data.entitlementDays,
        accrualMethod: body.data.accrualMethod,
        active: true,
        createdByUserId: membership.userId,
      })
      .returning();
    if (!created) return null;
    await tx.insert(auditEventsTable).values({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "leave_policy_created",
      targetType: "leave_policy",
      targetId: created.id,
      summary: `The ${name} leave policy was created.`,
      isDemo: organization.isDemo,
    });
    return created;
  });
  if (!policy) {
    res.status(500).json({ error: "Leave policy could not be created." });
    return;
  }
  res.status(201).json(
    CreateLeavePolicyResponse.parse({
      id: policy.id,
      code: policy.code,
      name: policy.name,
      entitlementDays: policy.entitlementDays,
      accrualMethod: policy.accrualMethod,
      active: policy.active,
    }),
  );
});

router.patch(
  "/leave-policies/:policyId",
  async (req, res): Promise<void> => {
    const membership = await requireRoles(req, res, adminRoles);
    if (!membership) return;
    const params = UpdateLeavePolicyParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = UpdateLeavePolicyBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const name = body.data.name.trim();
    if (!name) {
      res.status(400).json({ error: "Leave type name cannot be blank." });
      return;
    }
    const organization = await getPeopleOsOrganization(membership.organizationId);
    if (!organization) {
      res.status(503).json({ error: "PeopleOS organization is not initialized." });
      return;
    }
    if (!process.env.DATABASE_URL) {
      const target = DEMO_LEAVE_POLICIES.find(
        (p) =>
          p.id === params.data.policyId &&
          p.organizationId === membership.organizationId,
      );
      if (!target) {
        res.status(404).json({ error: "Leave policy not found." });
        return;
      }
      target.name = name;
      target.entitlementDays = body.data.entitlementDays;
      target.accrualMethod = body.data.accrualMethod;
      target.active = body.data.active;
      await recordAuditEvent({
        organizationId: membership.organizationId,
        actorUserId: membership.userId,
        actor: membership.role,
        action: "leave_policy_updated",
        targetType: "leave_policy",
        targetId: target.id,
        summary: `The ${target.name} leave policy was updated.`,
        isDemo: organization.isDemo,
      });
      res.json(
        UpdateLeavePolicyResponse.parse({
          id: target.id,
          code: target.code,
          name: target.name,
          entitlementDays: target.entitlementDays,
          accrualMethod: target.accrualMethod,
          active: target.active,
        }),
      );
      return;
    }
    const updated = await db.transaction(async (tx) => {
      const [policy] = await tx
        .update(leavePoliciesTable)
        .set({
          name,
          entitlementDays: body.data.entitlementDays,
          accrualMethod: body.data.accrualMethod,
          active: body.data.active,
        })
        .where(
          and(
            eq(leavePoliciesTable.id, params.data.policyId),
            eq(leavePoliciesTable.organizationId, membership.organizationId),
          ),
        )
        .returning();
      if (!policy) return null;
      await tx.insert(auditEventsTable).values({
        organizationId: membership.organizationId,
        actorUserId: membership.userId,
        actor: membership.role,
        action: "leave_policy_updated",
        targetType: "leave_policy",
        targetId: policy.id,
        summary: `The ${policy.name} leave policy was updated.`,
        isDemo: organization.isDemo,
      });
      return policy;
    });
    if (!updated) {
      res.status(404).json({ error: "Leave policy not found." });
      return;
    }
    res.json(
      UpdateLeavePolicyResponse.parse({
        id: updated.id,
        code: updated.code,
        name: updated.name,
        entitlementDays: updated.entitlementDays,
        accrualMethod: updated.accrualMethod,
        active: updated.active,
      }),
    );
  },
);

router.get("/leave-balances", async (req, res): Promise<void> => {
  const query = ListLeaveBalancesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const membership = await ensureMembership(req, res);
  if (!membership) return;
  const isOrganizationAdmin = adminRoles.includes(membership.role);
  const year = query.data.year ?? new Date().getUTCFullYear();

  if (!process.env.DATABASE_URL) {
    let permittedDemoEmployees = isOrganizationAdmin
      ? DEMO_EMPLOYEES_LIST
      : membership.role === PEOPLEOS_ROLES.departmentManager && membership.employeeId
        ? DEMO_EMPLOYEES_LIST.filter(
            (e) =>
              e.id === membership.employeeId ||
              e.managerId === membership.employeeId,
          )
        : membership.employeeId
          ? DEMO_EMPLOYEES_LIST.filter((e) => e.id === membership.employeeId)
          : [];

    if (query.data.employeeId) {
      if (!permittedDemoEmployees.some((e) => e.id === query.data.employeeId)) {
        res
          .status(403)
          .json({ error: "You cannot view leave balances for this employee." });
        return;
      }
      permittedDemoEmployees = permittedDemoEmployees.filter(
        (e) => e.id === query.data.employeeId,
      );
    }

    const policies = DEMO_LEAVE_POLICIES.filter(
      (p) => p.organizationId === membership.organizationId,
    ).sort((a, b) => a.name.localeCompare(b.name));

    const balances = await Promise.all(
      permittedDemoEmployees.flatMap((employee) =>
        policies.map(async (policy) => {
          const relevantRequests = DEMO_LEAVE_STORE.filter(
            (request) =>
              request.employeeId === employee.id &&
              request.leaveType === policy.code &&
              (request.status === "approved" || request.status === "pending"),
          );
          const initialUsedDays = relevantRequests
            .filter((request) => request.status === "approved")
            .reduce(
              (total, request) =>
                total +
                businessDaysForYear(
                  dateOnly(request.startDate),
                  dateOnly(request.endDate),
                  year,
                ),
              0,
            );
          const initialPendingDays = relevantRequests
            .filter((request) => request.status === "pending")
            .reduce(
              (total, request) =>
                total +
                businessDaysForYear(
                  dateOnly(request.startDate),
                  dateOnly(request.endDate),
                  year,
                ),
              0,
            );
          const ledgerBal = await ensureLeaveBalanceInitialized({
            organizationId: membership.organizationId,
            employeeId: employee.id,
            leaveTypeCode: policy.code,
            leaveYear: year,
            entitlementDays: policy.entitlementDays,
            accrualMethod: policy.accrualMethod,
            initialUsedDays,
            initialPendingDays,
          });
          return {
            employeeId: employee.id,
            employeeName: `${employee.firstName} ${employee.lastName}`,
            leaveType: policy.code,
            leaveTypeName: policy.name,
            year,
            entitlementDays: hundredthsToWholeDays(ledgerBal.entitledHundredths),
            accruedDays: hundredthsToWholeDays(ledgerBal.accruedHundredths),
            usedDays: hundredthsToWholeDays(ledgerBal.usedHundredths),
            pendingDays: hundredthsToWholeDays(ledgerBal.pendingHundredths),
            remainingDays: hundredthsToWholeDays(ledgerBal.availableHundredths),
            accrualMethod: policy.accrualMethod,
            active: policy.active,
          };
        }),
      ),
    );
    res.json(ListLeaveBalancesResponse.parse(balances));
    return;
  }

  let permittedEmployees: {
    id: string;
    firstName: string;
    lastName: string;
  }[] = [];

  if (isOrganizationAdmin) {
    const conditions = [
      eq(employeesTable.organizationId, membership.organizationId),
    ];
    if (query.data.employeeId) {
      conditions.push(eq(employeesTable.id, query.data.employeeId));
    }
    permittedEmployees = await db
      .select({
        id: employeesTable.id,
        firstName: employeesTable.firstName,
        lastName: employeesTable.lastName,
      })
      .from(employeesTable)
      .where(and(...conditions));
  } else if (membership.role === PEOPLEOS_ROLES.departmentManager) {
    const conditions = [
      eq(employeesTable.organizationId, membership.organizationId),
    ];
    if (membership.employeeId) {
      conditions.push(
        inArray(employeesTable.id, [
          membership.employeeId,
          ...(
            await db
              .select({ id: employeesTable.id })
              .from(employeesTable)
              .where(
                and(
                  eq(employeesTable.organizationId, membership.organizationId),
                  eq(employeesTable.managerId, membership.employeeId),
                ),
              )
          ).map((employee) => employee.id),
        ]),
      );
    } else {
      res.json(ListLeaveBalancesResponse.parse([]));
      return;
    }
    permittedEmployees = await db
      .select({
        id: employeesTable.id,
        firstName: employeesTable.firstName,
        lastName: employeesTable.lastName,
      })
      .from(employeesTable)
      .where(and(...conditions));
  } else if (membership.employeeId) {
    permittedEmployees = await db
      .select({
        id: employeesTable.id,
        firstName: employeesTable.firstName,
        lastName: employeesTable.lastName,
      })
      .from(employeesTable)
      .where(
        and(
          eq(employeesTable.organizationId, membership.organizationId),
          eq(employeesTable.id, membership.employeeId),
        ),
      );
  }

  if (
    query.data.employeeId &&
    !permittedEmployees.some((employee) => employee.id === query.data.employeeId)
  ) {
    res.status(403).json({ error: "You cannot view leave balances for this employee." });
    return;
  }
  if (!permittedEmployees.length) {
    res.json(ListLeaveBalancesResponse.parse([]));
    return;
  }

  const employeeIds = permittedEmployees.map((employee) => employee.id);
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const [policies, requests] = await Promise.all([
    db
      .select()
      .from(leavePoliciesTable)
      .where(eq(leavePoliciesTable.organizationId, membership.organizationId))
      .orderBy(leavePoliciesTable.name),
    db
      .select()
      .from(leaveRequestsTable)
      .where(
        and(
          eq(leaveRequestsTable.organizationId, membership.organizationId),
          inArray(leaveRequestsTable.employeeId, employeeIds),
          inArray(leaveRequestsTable.status, ["pending", "approved"]),
          lte(leaveRequestsTable.startDate, yearEnd),
          gte(leaveRequestsTable.endDate, yearStart),
        ),
      ),
  ]);
  const employeesById = new Map(
    permittedEmployees.map((employee) => [
      employee.id,
      `${employee.firstName} ${employee.lastName}`,
    ]),
  );
  const balances = await Promise.all(
    permittedEmployees.flatMap((employee) =>
      policies.map(async (policy) => {
        const relevantRequests = requests.filter(
          (request) =>
            request.employeeId === employee.id &&
            request.leaveType === policy.code,
        );
        const initialUsedDays = relevantRequests
          .filter((request) => request.status === "approved")
          .reduce(
            (total, request) =>
              total + businessDaysForYear(request.startDate, request.endDate, year),
            0,
          );
        const initialPendingDays = relevantRequests
          .filter((request) => request.status === "pending")
          .reduce(
            (total, request) =>
              total + businessDaysForYear(request.startDate, request.endDate, year),
            0,
          );
        const ledgerBal = await ensureLeaveBalanceInitialized({
          organizationId: membership.organizationId,
          employeeId: employee.id,
          leaveTypeCode: policy.code,
          leaveYear: year,
          entitlementDays: policy.entitlementDays,
          accrualMethod: policy.accrualMethod,
          initialUsedDays,
          initialPendingDays,
        });
        return {
          employeeId: employee.id,
          employeeName: employeesById.get(employee.id) ?? "Employee",
          leaveType: policy.code,
          leaveTypeName: policy.name,
          year,
          entitlementDays: hundredthsToWholeDays(ledgerBal.entitledHundredths),
          accruedDays: hundredthsToWholeDays(ledgerBal.accruedHundredths),
          usedDays: hundredthsToWholeDays(ledgerBal.usedHundredths),
          pendingDays: hundredthsToWholeDays(ledgerBal.pendingHundredths),
          remainingDays: hundredthsToWholeDays(ledgerBal.availableHundredths),
          accrualMethod: policy.accrualMethod,
          active: policy.active,
        };
      }),
    ),
  );
  res.json(ListLeaveBalancesResponse.parse(balances));
});

// GET /api/leave/holidays
router.get("/leave/holidays", async (req, res): Promise<void> => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;
  const holidays = await listOrgHolidays(membership.organizationId);
  res.json({
    holidays,
    total: holidays.length,
    editableNote:
      "Pre-seeded with statutory Kenya public holidays; HR admins should review variable gazetted holidays (e.g. Eid) annually.",
  });
});

// POST /api/leave/holidays
router.post("/leave/holidays", async (req, res): Promise<void> => {
  const membership = await requirePermission(
    req,
    res,
    PERMISSIONS.LEAVE_CONFIGURE_CALENDAR,
  );
  if (!membership) return;

  try {
    const updated = await upsertOrgHoliday({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actorName: membership.role,
      date: String(req.body?.date ?? ""),
      name: String(req.body?.name ?? ""),
      sourceNote:
        typeof req.body?.sourceNote === "string"
          ? req.body.sourceNote
          : undefined,
    });
    res.status(201).json({ holidays: updated, total: updated.length });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to save public holiday.",
    });
  }
});

// DELETE /api/leave/holidays/:date
router.delete("/leave/holidays/:date", async (req, res): Promise<void> => {
  const membership = await requirePermission(
    req,
    res,
    PERMISSIONS.LEAVE_CONFIGURE_CALENDAR,
  );
  if (!membership) return;

  const updated = await deleteOrgHoliday({
    organizationId: membership.organizationId,
    actorUserId: membership.userId,
    actorName: membership.role,
    date: String(req.params.date ?? ""),
  });
  if (!updated) {
    res.status(404).json({ error: "Holiday date not found." });
    return;
  }
  res.json({ holidays: updated, total: updated.length });
});

// POST /api/leave/requests/preview — Computes working days excluding holidays/weekends & team overlap warnings without persisting
router.post("/leave/requests/preview", async (req, res): Promise<void> => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const employeeId = String(
    req.body?.employeeId ?? membership.employeeId ?? "",
  ).trim();
  const leaveType = String(req.body?.leaveType ?? "annual").trim();
  const startDate = String(req.body?.startDate ?? "").slice(0, 10);
  const endDate = String(req.body?.endDate ?? "").slice(0, 10);
  const rawHalfDay = req.body?.halfDay;
  const halfDay: "none" | "am" | "pm" =
    rawHalfDay === "am" || rawHalfDay === "pm" ? rawHalfDay : "none";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    res.status(400).json({ error: "Valid YYYY-MM-DD startDate and endDate are required." });
    return;
  }
  if (endDate < startDate) {
    res.status(400).json({ error: "End date must be on or after the start date." });
    return;
  }

  const effectiveCalendar = await resolveEffectiveWorkCalendar(
    membership.organizationId,
  );
  const breakdown = computeLeaveBreakdown({
    startDate,
    endDate,
    halfDay,
    calendar: effectiveCalendar,
  });

  // Lookup target employee + balance + team conflicts
  const targetEmployee = !process.env.DATABASE_URL
    ? DEMO_EMPLOYEES_LIST.find((e) => e.id === employeeId) ?? null
    : (
        await db
          .select()
          .from(employeesTable)
          .where(
            and(
              eq(employeesTable.id, employeeId),
              eq(employeesTable.organizationId, membership.organizationId),
            ),
          )
          .limit(1)
      )[0] ?? null;

  const sameDeptEmployees = !process.env.DATABASE_URL
    ? targetEmployee
      ? DEMO_EMPLOYEES_LIST.filter(
          (e) =>
            e.departmentId === targetEmployee.departmentId &&
            e.id !== targetEmployee.id &&
            e.status !== "former",
        )
      : []
    : targetEmployee
      ? await db
          .select()
          .from(employeesTable)
          .where(
            and(
              eq(employeesTable.organizationId, membership.organizationId),
              eq(employeesTable.departmentId, targetEmployee.departmentId),
            ),
          )
      : [];

  const sameDeptIds = new Set(sameDeptEmployees.map((e) => e.id));
  const orgRequests = !process.env.DATABASE_URL
    ? DEMO_LEAVE_STORE
    : await db
        .select()
        .from(leaveRequestsTable)
        .where(eq(leaveRequestsTable.organizationId, membership.organizationId));

  const overlapsSelf = orgRequests.some(
    (r) =>
      r.employeeId === employeeId &&
      (r.status === "pending" || r.status === "approved") &&
      dateOnly(r.startDate) <= endDate &&
      dateOnly(r.endDate) >= startDate,
  );

  const departmentConflicts = orgRequests
    .filter(
      (r) =>
        sameDeptIds.has(r.employeeId) &&
        r.employeeId !== employeeId &&
        (r.status === "pending" || r.status === "approved") &&
        dateOnly(r.startDate) <= endDate &&
        dateOnly(r.endDate) >= startDate,
    )
    .map((r) => {
      const peer = sameDeptEmployees.find((e) => e.id === r.employeeId);
      return {
        employeeId: r.employeeId,
        employeeName: peer ? `${peer.firstName} ${peer.lastName}` : "Teammate",
        leaveType: r.leaveType,
        startDate: dateOnly(r.startDate),
        endDate: dateOnly(r.endDate),
        status: r.status,
      };
    });

  const deptHeadcount = sameDeptEmployees.filter((e) => e.id !== employeeId).length + (targetEmployee ? 1 : 0);
  const projectedAway = departmentConflicts.length + (breakdown.effectiveWorkingDays > 0 ? 1 : 0);
  const projectedCoveragePct =
    deptHeadcount > 0
      ? Math.max(0, Math.round(((deptHeadcount - projectedAway) / deptHeadcount) * 100))
      : 100;

  const year = Number(startDate.slice(0, 4));
  const policy = !process.env.DATABASE_URL
    ? DEMO_LEAVE_POLICIES.find(
        (p) =>
          p.organizationId === membership.organizationId &&
          p.code === leaveType,
      ) ?? null
    : (
        await db
          .select()
          .from(leavePoliciesTable)
          .where(
            and(
              eq(leavePoliciesTable.organizationId, membership.organizationId),
              eq(leavePoliciesTable.code, leaveType),
            ),
          )
          .limit(1)
      )[0] ?? null;

  let balanceSummary: {
    policyConfigured: boolean;
    entitlementDays: number;
    accruedDays: number;
    usedAndPendingDays: number;
    remainingBeforeRequest: number;
    remainingAfterRequest: number;
  } = {
    policyConfigured: Boolean(policy),
    entitlementDays: policy?.entitlementDays ?? 0,
    accruedDays: 0,
    usedAndPendingDays: 0,
    remainingBeforeRequest: 0,
    remainingAfterRequest: 0,
  };

  if (policy) {
    const accrued = accruedDaysForYear(policy, year, new Date());
    const usedOrPending = orgRequests
      .filter(
        (r) =>
          r.employeeId === employeeId &&
          r.leaveType === policy.code &&
          (r.status === "pending" || r.status === "approved"),
      )
      .reduce(
        (total, r) => total + businessDaysForYear(dateOnly(r.startDate), dateOnly(r.endDate), year),
        0,
      );
    balanceSummary = {
      policyConfigured: true,
      entitlementDays: policy.entitlementDays,
      accruedDays: accrued,
      usedAndPendingDays: usedOrPending,
      remainingBeforeRequest: accrued - usedOrPending,
      remainingAfterRequest: accrued - usedOrPending - breakdown.effectiveWorkingDays,
    };
  }

  const overlappingRequests = orgRequests
    .filter(
      (r) =>
        r.employeeId === employeeId &&
        (r.status === "pending" || r.status === "approved") &&
        dateOnly(r.startDate) <= endDate &&
        dateOnly(r.endDate) >= startDate,
    )
    .map((r) => ({
      id: r.id,
      startDate: dateOnly(r.startDate),
      endDate: dateOnly(r.endDate),
      status: r.status,
    }));

  const recommendation = await evaluateLeaveRecommendation({
    organizationId: membership.organizationId,
    employeeId,
    leaveTypeCode: leaveType,
    startDate,
    endDate,
    days: Math.ceil(breakdown.effectiveWorkingDays),
  });

  res.json({
    employeeId,
    leaveType,
    startDate,
    endDate,
    halfDay,
    ...breakdown,
    workingDays: breakdown.effectiveWorkingDays,
    hasOverlap: overlapsSelf,
    overlapsSelf,
    overlappingRequests,
    departmentConflicts,
    projectedCoveragePct,
    minimumCoverWarning:
      projectedCoveragePct < 70 || departmentConflicts.length > 0
        ? `Team coverage drops to ${projectedCoveragePct}% with ${departmentConflicts.length} overlapping department request(s).`
        : null,
    balanceSummary,
    recommendation,
  });
});

router.post("/leave-requests", async (req, res): Promise<void> => {
  const body = CreateLeaveRequestBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const membership = await ensureMembership(req, res);
  if (!membership) return;
  const organization = await getPeopleOsOrganization(membership.organizationId);
  if (!organization) {
    res.status(503).json({ error: "PeopleOS organization is not initialized." });
    return;
  }
  const input = body.data;
  const startDate = dateOnly(input.startDate);
  const endDate = dateOnly(input.endDate);
  if (endDate < startDate) {
    res.status(400).json({ error: "End date must be on or after the start date." });
    return;
  }
  const rawHalfDay = req.body?.halfDay;
  const halfDay: "none" | "am" | "pm" =
    rawHalfDay === "am" || rawHalfDay === "pm" ? rawHalfDay : "none";

  const effectiveCalendar = await resolveEffectiveWorkCalendar(
    membership.organizationId,
  );
  const calendarDaysResult = countCalendarWorkingDays(
    startDate,
    endDate,
    effectiveCalendar,
  );
  const breakdown = computeLeaveBreakdown({
    startDate,
    endDate,
    halfDay,
    calendar: effectiveCalendar,
  });
  const days = Math.max(
    calendarDaysResult.workingDays > 0 ? 1 : 0,
    Math.ceil(breakdown.effectiveWorkingDays),
  );
  if (breakdown.effectiveWorkingDays <= 0) {
    res.status(400).json({
      error:
        "Choose at least one working day (excluding configured rest days and public holidays).",
    });
    return;
  }
  if (!process.env.DATABASE_URL) {
    const demoEmp = DEMO_EMPLOYEES_LIST.find((e) => e.id === input.employeeId);
    if (!demoEmp) {
      res.status(404).json({ error: "Employee not found in this organization." });
      return;
    }
    const policy = DEMO_LEAVE_POLICIES.find(
      (p) =>
        p.organizationId === membership.organizationId &&
        p.code === input.leaveType &&
        p.active,
    );
    if (!policy) {
      res.status(400).json({
        error: "Choose an active leave type configured by your organization.",
      });
      return;
    }
    const overlap = DEMO_LEAVE_STORE.some(
      (r) =>
        r.employeeId === demoEmp.id &&
        (r.status === "pending" || r.status === "approved") &&
        dateOnly(r.startDate) <= endDate &&
        dateOnly(r.endDate) >= startDate,
    );
    if (overlap) {
      res.status(409).json({
        error: "This request overlaps an existing pending or approved leave request.",
      });
      return;
    }
    const existingRequests = DEMO_LEAVE_STORE.filter(
      (r) =>
        r.employeeId === demoEmp.id &&
        r.leaveType === policy.code &&
        (r.status === "pending" || r.status === "approved"),
    );
    const requestYearDays = businessDaysByYear(startDate, endDate);
    for (const [year, requestDaysForYear] of requestYearDays) {
      const leaveYearStart = `${year}-01-01`;
      const now = new Date();
      const requestedStart = new Date(`${startDate}T00:00:00.000Z`);
      const asOf =
        startDate.slice(0, 4) === String(year)
          ? new Date(Math.max(requestedStart.getTime(), now.getTime()))
          : new Date(`${leaveYearStart}T00:00:00.000Z`);
      const accrued = accruedDaysForYear(policy, year, asOf);
      const reservedDays = existingRequests.reduce(
        (total, request) =>
          total +
          businessDaysForYear(
            dateOnly(request.startDate),
            dateOnly(request.endDate),
            year,
          ),
        0,
      );
      if (reservedDays + requestDaysForYear > accrued) {
        res.status(409).json({
          error: `This request exceeds the available ${policy.name} balance for ${year}. ${accrued - reservedDays} day(s) are available.`,
        });
        return;
      }
    }
    const newReq: DemoLeaveItem = {
      id: `leave-${Date.now()}`,
      employeeId: demoEmp.id,
      employeeName: `${demoEmp.firstName} ${demoEmp.lastName}`,
      leaveType: policy.code,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      days,
      reason: input.reason,
      status: "pending",
      approverId: null,
      decisionComment: null,
      submittedAt: new Date(),
      decidedAt: null,
      isDemo: true,
    };
    DEMO_LEAVE_STORE.unshift(newReq);
    const reqYear = Number(startDate.slice(0, 4)) || new Date().getUTCFullYear();
    await postLeaveLedgerTransaction({
      organizationId: membership.organizationId,
      employeeId: demoEmp.id,
      leaveTypeCode: policy.code,
      leaveYear: reqYear,
      entryType: "pending_reservation",
      deltaHundredths: daysToHundredths(days),
      leaveRequestId: newReq.id,
      reason: `Reserved ${days} day(s) for pending ${policy.name} request (${startDate}..${endDate})`,
      idempotencyKey: `reserve-${newReq.id}`,
      createdByUserId: membership.userId,
      entitlementDays: policy.entitlementDays,
      accrualMethod: policy.accrualMethod,
    });
    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "leave_request_submitted",
      targetType: "leave_request",
      targetId: newReq.id,
      summary: `Leave request submitted for ${newReq.employeeName}.`,
      isDemo: true,
    });
    res.status(201).json(CreateLeaveRequestResponse.parse(newReq));
    return;
  }

  const [employee] = await db
    .select()
    .from(employeesTable)
    .where(
      and(
        eq(employeesTable.id, input.employeeId),
        eq(employeesTable.organizationId, organization.id),
      ),
    )
    .limit(1);
  if (!employee) {
    res.status(404).json({ error: "Employee not found in this organization." });
    return;
  }
  if (membership.role === PEOPLEOS_ROLES.employee) {
    if (membership.employeeId !== employee.id) {
      res.status(403).json({ error: "Employees may only request leave for themselves." });
      return;
    }
  } else if (
    membership.role === PEOPLEOS_ROLES.departmentManager &&
    membership.employeeId !== employee.managerId &&
    membership.employeeId !== employee.id
  ) {
    res.status(403).json({ error: "Managers may only request leave for themselves or their direct reports." });
    return;
  }
  if (
    organization.isDemo &&
    !employee.workEmail.toLowerCase().endsWith("@rekker-demo.invalid")
  ) {
    res.status(400).json({ error: "Leave requests in demo mode must use synthetic employee records." });
    return;
  }
  const requestResult = await db.transaction(async (tx) => {
    const [lockedEmployee] = await tx
      .select({ id: employeesTable.id })
      .from(employeesTable)
      .where(
        and(
          eq(employeesTable.id, employee.id),
          eq(employeesTable.organizationId, organization.id),
        ),
      )
      .for("update");
    if (!lockedEmployee) return { kind: "employee_missing" as const };

    const [policy] = await tx
      .select()
      .from(leavePoliciesTable)
      .where(
        and(
          eq(leavePoliciesTable.organizationId, organization.id),
          eq(leavePoliciesTable.code, input.leaveType),
          eq(leavePoliciesTable.active, true),
        ),
      )
      .limit(1);
    if (!policy) return { kind: "policy_unavailable" as const };

    const overlaps = await tx
      .select({ id: leaveRequestsTable.id })
      .from(leaveRequestsTable)
      .where(
        and(
          eq(leaveRequestsTable.organizationId, organization.id),
          eq(leaveRequestsTable.employeeId, employee.id),
          inArray(leaveRequestsTable.status, ["pending", "approved"]),
          lte(leaveRequestsTable.startDate, endDate),
          gte(leaveRequestsTable.endDate, startDate),
        ),
      )
      .limit(1);
    if (overlaps.length) return { kind: "overlap" as const };

    const existingRequests = await tx
      .select({
        startDate: leaveRequestsTable.startDate,
        endDate: leaveRequestsTable.endDate,
      })
      .from(leaveRequestsTable)
      .where(
        and(
          eq(leaveRequestsTable.organizationId, organization.id),
          eq(leaveRequestsTable.employeeId, employee.id),
          eq(leaveRequestsTable.leaveType, policy.code),
          inArray(leaveRequestsTable.status, ["pending", "approved"]),
        ),
      );
    const requestYearDays = businessDaysByYear(startDate, endDate);
    for (const [year, requestDaysForYear] of requestYearDays) {
      const leaveYearStart = `${year}-01-01`;
      const now = new Date();
      const requestedStart = new Date(`${startDate}T00:00:00.000Z`);
      const asOf =
        startDate.slice(0, 4) === String(year)
          ? new Date(Math.max(requestedStart.getTime(), now.getTime()))
          : new Date(`${leaveYearStart}T00:00:00.000Z`);
      const accrued = accruedDaysForYear(policy, year, asOf);
      const reservedDays = existingRequests.reduce(
        (total, request) =>
          total + businessDaysForYear(request.startDate, request.endDate, year),
        0,
      );
      if (reservedDays + requestDaysForYear > accrued) {
        return {
          kind: "insufficient_balance" as const,
          year,
          remainingDays: accrued - reservedDays,
          leaveTypeName: policy.name,
        };
      }
    }

    const [created] = await tx
      .insert(leaveRequestsTable)
      .values({
        organizationId: organization.id,
        employeeId: employee.id,
        leaveType: policy.code,
        startDate,
        endDate,
        days,
        reason: input.reason,
        status: "pending",
        createdByUserId: membership.userId,
        isDemo: organization.isDemo,
      })
      .returning();
    if (!created) return { kind: "insert_failed" as const };
    const reqYear = Number(startDate.slice(0, 4)) || new Date().getUTCFullYear();
    await postLeaveLedgerTransaction({
      organizationId: organization.id,
      employeeId: employee.id,
      leaveTypeCode: policy.code,
      leaveYear: reqYear,
      entryType: "pending_reservation",
      deltaHundredths: daysToHundredths(days),
      leaveRequestId: created.id,
      reason: `Reserved ${days} day(s) for pending ${policy.name} request (${startDate}..${endDate})`,
      idempotencyKey: `reserve-${created.id}`,
      createdByUserId: membership.userId,
      entitlementDays: policy.entitlementDays,
      accrualMethod: policy.accrualMethod,
      tx: tx as unknown as typeof db,
    });
    await tx.insert(auditEventsTable).values({
      organizationId: organization.id,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "leave_request_submitted",
      targetType: "leave_request",
      targetId: created.id,
      summary: "A leave request was submitted.",
      isDemo: organization.isDemo,
    });
    return { kind: "created" as const, request: created };
  });
  if (requestResult.kind === "policy_unavailable") {
    res.status(400).json({
      error: "Choose an active leave type configured by your organization.",
    });
    return;
  }
  if (requestResult.kind === "overlap") {
    res.status(409).json({
      error: "This request overlaps an existing pending or approved leave request.",
    });
    return;
  }
  if (requestResult.kind === "insufficient_balance") {
    res.status(409).json({
      error: `This request exceeds the available ${requestResult.leaveTypeName} balance for ${requestResult.year}. ${requestResult.remainingDays} day(s) are available.`,
    });
    return;
  }
  if (requestResult.kind !== "created") {
    if (requestResult.kind === "employee_missing") {
      res.status(404).json({ error: "Employee not found in this organization." });
      return;
    }
    res.status(500).json({ error: "Leave request could not be submitted." });
    return;
  }
  const [response] = await serializeRequests(organization.id, [
    requestResult.request,
  ]);
  res.status(201).json(CreateLeaveRequestResponse.parse(response));
});

router.get("/approvals", async (req, res): Promise<void> => {
  const membership = await requireRoles(req, res, approverRoles);
  if (!membership) return;
  if (!process.env.DATABASE_URL) {
    const pending = DEMO_LEAVE_STORE.filter((r) => r.status === "pending");
    const approvals = pending.map((r) => ({
      id: r.id,
      type: "leave" as const,
      title: `${r.leaveType} leave · ${r.days} day${r.days === 1 ? "" : "s"}`,
      requester: r.employeeName,
      submittedAt: r.submittedAt,
      href: "/leave",
    }));
    res.json(ListApprovalsResponse.parse(approvals));
    return;
  }
  const conditions = [
    eq(leaveRequestsTable.organizationId, membership.organizationId),
    eq(leaveRequestsTable.status, "pending"),
  ];
  if (
    membership.role === PEOPLEOS_ROLES.departmentManager &&
    membership.employeeId
  ) {
    const reports = await db
      .select({ id: employeesTable.id })
      .from(employeesTable)
      .where(
        and(
          eq(employeesTable.organizationId, membership.organizationId),
          eq(employeesTable.managerId, membership.employeeId),
        ),
      );
    if (!reports.length) {
      res.json(ListApprovalsResponse.parse([]));
      return;
    }
    conditions.push(
      inArray(
        leaveRequestsTable.employeeId,
        reports.map((employee) => employee.id),
      ),
    );
  }
  const requests = await db
    .select()
    .from(leaveRequestsTable)
    .where(and(...conditions))
    .orderBy(leaveRequestsTable.submittedAt);
  const people = await serializeRequests(membership.organizationId, requests);
  const response = people.map((request) => ({
    id: request.id,
    type: "leave" as const,
    title: `${request.leaveType} leave · ${request.days} day${request.days === 1 ? "" : "s"}`,
    requester: request.employeeName,
    submittedAt: request.submittedAt,
    href: "/leave",
  }));
  res.json(ListApprovalsResponse.parse(response));
});

router.post(
  "/leave-requests/:requestId/decision",
  async (req, res): Promise<void> => {
    const params = DecideLeaveRequestParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = DecideLeaveRequestBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const membership = await requireRoles(req, res, approverRoles);
    if (!membership) return;
    if (!process.env.DATABASE_URL) {
      const target = DEMO_LEAVE_STORE.find((r) => r.id === params.data.requestId);
      if (!target) {
        res.status(404).json({ error: "Leave request not found." });
        return;
      }
      if (target.status !== "pending") {
        res.status(409).json({ error: "This request has already been decided." });
        return;
      }
      const demoTargetEmp = DEMO_EMPLOYEES_LIST.find(
        (e) => e.id === target.employeeId,
      );
      const delegation = findActiveDelegatorForDelegate(
        membership.organizationId,
        membership.userId,
        demoTargetEmp?.managerId,
      );
      const prevState = {
        status: target.status,
        decisionComment: target.decisionComment,
        decidedAt: target.decidedAt,
        approverId: target.approverId,
      };
      const nextStatus = body.data.decision === "approve" ? "approved" : "rejected";
      target.status = nextStatus;
      target.decisionComment = body.data.comment ?? null;
      target.decidedAt = new Date();
      target.approverId = membership.userId;
      const decYear = Number(dateOnly(target.startDate).slice(0, 4)) || new Date().getUTCFullYear();
      const policyObj = DEMO_LEAVE_POLICIES.find(
        (p) => p.organizationId === membership.organizationId && p.code === target.leaveType,
      );
      await postLeaveLedgerTransaction({
        organizationId: membership.organizationId,
        employeeId: target.employeeId,
        leaveTypeCode: target.leaveType,
        leaveYear: decYear,
        entryType: "reservation_release",
        deltaHundredths: -daysToHundredths(target.days),
        leaveRequestId: target.id,
        reason: `Released pending reservation on ${nextStatus} leave request`,
        idempotencyKey: `rel-${nextStatus}-${target.id}`,
        createdByUserId: membership.userId,
        entitlementDays: policyObj?.entitlementDays ?? 21,
        accrualMethod: policyObj?.accrualMethod ?? "annual",
      });
      if (nextStatus === "approved") {
        await postLeaveLedgerTransaction({
          organizationId: membership.organizationId,
          employeeId: target.employeeId,
          leaveTypeCode: target.leaveType,
          leaveYear: decYear,
          entryType: "approved_deduction",
          deltaHundredths: daysToHundredths(target.days),
          leaveRequestId: target.id,
          reason: `Deducted ${target.days} approved ${target.leaveType} leave day(s)`,
          idempotencyKey: `approve-${target.id}`,
          createdByUserId: membership.userId,
          entitlementDays: policyObj?.entitlementDays ?? 21,
          accrualMethod: policyObj?.accrualMethod ?? "annual",
        });
      }
      try {
        await recordAuditEvent({
          organizationId: membership.organizationId,
          actorUserId: membership.userId,
          actor: membership.role,
          onBehalfOf: delegation?.delegatorUserId ?? null,
          action: target.status === "approved" ? "leave_request_approved" : "leave_request_rejected",
          targetType: "leave_request",
          targetId: target.id,
          summary: `Leave request for ${target.employeeName} was ${target.status}${delegation ? ` (on behalf of ${delegation.delegatorName})` : ""}.`,
          correlationId: req.correlationId,
          critical: true,
          isDemo: true,
        });
      } catch (err) {
        target.status = prevState.status;
        target.decisionComment = prevState.decisionComment;
        target.decidedAt = prevState.decidedAt;
        target.approverId = prevState.approverId;
        throw err;
      }
      res.json(DecideLeaveRequestResponse.parse(target));
      return;
    }
    const [request] = await db
      .select()
      .from(leaveRequestsTable)
      .where(
        and(
          eq(leaveRequestsTable.id, params.data.requestId),
          eq(leaveRequestsTable.organizationId, membership.organizationId),
        ),
      )
      .limit(1);
    if (!request) {
      res.status(404).json({ error: "Leave request not found." });
      return;
    }
    if (request.status !== "pending") {
      res.status(409).json({ error: "This request has already been decided." });
      return;
    }
    const [empForDelegation] = await db
      .select({ managerId: employeesTable.managerId })
      .from(employeesTable)
      .where(eq(employeesTable.id, request.employeeId))
      .limit(1);
    const activeDelegation = findActiveDelegatorForDelegate(
      membership.organizationId,
      membership.userId,
      empForDelegation?.managerId,
    );
    const canManageDirect = await canManageRequest(
      membership.organizationId,
      membership.employeeId ?? "",
      membership.role,
      request.employeeId,
    );
    if (
      membership.role === PEOPLEOS_ROLES.departmentManager &&
      !canManageDirect &&
      !activeDelegation
    ) {
      res.status(403).json({ error: "You cannot approve leave for this employee." });
      return;
    }
    if (request.createdByUserId === membership.userId) {
      res.status(403).json({ error: "You cannot approve a leave request you submitted." });
      return;
    }
    const status = body.data.decision === "approve" ? "approved" : "rejected";
    const updated = await db.transaction(async (tx) => {
      const [result] = await tx
        .update(leaveRequestsTable)
        .set({
          status,
          approverUserId: membership.userId,
          decisionComment: body.data.comment ?? null,
          decidedAt: new Date(),
        })
        .where(
          and(
            eq(leaveRequestsTable.id, request.id),
            eq(leaveRequestsTable.organizationId, membership.organizationId),
            eq(leaveRequestsTable.status, "pending"),
          ),
        )
        .returning();
      if (!result) return null;
      const decYear = Number(dateOnly(request.startDate).slice(0, 4)) || new Date().getUTCFullYear();
      await postLeaveLedgerTransaction({
        organizationId: membership.organizationId,
        employeeId: request.employeeId,
        leaveTypeCode: request.leaveType,
        leaveYear: decYear,
        entryType: "reservation_release",
        deltaHundredths: -daysToHundredths(request.days),
        leaveRequestId: request.id,
        reason: `Released pending reservation on ${status} leave request`,
        idempotencyKey: `rel-${status}-${request.id}`,
        createdByUserId: membership.userId,
        tx: tx as unknown as typeof db,
      });
      if (status === "approved") {
        await postLeaveLedgerTransaction({
          organizationId: membership.organizationId,
          employeeId: request.employeeId,
          leaveTypeCode: request.leaveType,
          leaveYear: decYear,
          entryType: "approved_deduction",
          deltaHundredths: daysToHundredths(request.days),
          leaveRequestId: request.id,
          reason: `Deducted ${request.days} approved ${request.leaveType} leave day(s)`,
          idempotencyKey: `approve-${request.id}`,
          createdByUserId: membership.userId,
          tx: tx as unknown as typeof db,
        });
      }
      await recordAuditEvent({
        organizationId: membership.organizationId,
        actorUserId: membership.userId,
        actor: membership.role,
        onBehalfOf: activeDelegation?.delegatorUserId ?? null,
        action: status === "approved" ? "leave_request_approved" : "leave_request_rejected",
        targetType: "leave_request",
        targetId: request.id,
        summary: `A leave request was ${status}${activeDelegation ? ` (on behalf of ${activeDelegation.delegatorName})` : ""}.`,
        correlationId: req.correlationId,
        critical: true,
        isDemo: request.isDemo,
        tx: tx as unknown as typeof db,
      });
      return result;
    });
    if (!updated) {
      res.status(409).json({ error: "This request has already been decided." });
      return;
    }
    const [response] = await serializeRequests(membership.organizationId, [
      updated,
    ]);
    res.json(DecideLeaveRequestResponse.parse(response));
  },
);

router.get("/leave/department-coverage", async (req, res): Promise<void> => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const startDate =
    typeof req.query.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
      ? req.query.startDate
      : new Date().toISOString().slice(0, 10);
  const endDate =
    typeof req.query.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
      ? req.query.endDate
      : new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10);

  const employees = process.env.DATABASE_URL
    ? await db
        .select()
        .from(employeesTable)
        .where(eq(employeesTable.organizationId, membership.organizationId))
    : DEMO_EMPLOYEES_LIST;

  const leaveRows = process.env.DATABASE_URL
    ? await db
        .select()
        .from(leaveRequestsTable)
        .where(
          and(
            eq(leaveRequestsTable.organizationId, membership.organizationId),
            eq(leaveRequestsTable.status, "approved"),
            lte(leaveRequestsTable.startDate, endDate),
            gte(leaveRequestsTable.endDate, startDate),
          ),
        )
    : DEMO_LEAVE_STORE.filter(
        (r) =>
          r.status === "approved" &&
          dateOnly(r.startDate) <= endDate &&
          dateOnly(r.endDate) >= startDate,
      );

  const onLeaveEmpIds = new Set(leaveRows.map((l) => l.employeeId));

  const departments = DEMO_DEPARTMENTS_LIST.map((dept) => {
    const deptEmps = employees.filter(
      (e) => e.departmentId === dept.id && e.status !== "former",
    );
    const awayEmps = deptEmps.filter(
      (e) => e.status === "on_leave" || onLeaveEmpIds.has(e.id),
    );
    const availableCount = deptEmps.length - awayEmps.length;
    return {
      departmentId: dept.id,
      departmentCode: dept.code,
      departmentName: dept.name,
      activeHeadcount: deptEmps.length,
      onLeaveOrScheduledCount: awayEmps.length,
      availableCount,
      coveragePct:
        deptEmps.length > 0
          ? Math.round((availableCount / deptEmps.length) * 100)
          : 100,
    };
  });

  res.json({
    startDate,
    endDate,
    departments,
    items: departments,
  });
});

// ─── Workstream: Team Availability & Role-Aware Leave Calendar ────────────────

router.get(["/leave/calendar", "/leave-calendar"], async (req, res): Promise<void> => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const nowIso = new Date().toISOString().slice(0, 10);
  const month =
    typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : nowIso.slice(0, 7);

  const startDate =
    typeof req.query.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
      ? req.query.startDate
      : `${month}-01`;

  const endDate =
    typeof req.query.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
      ? req.query.endDate
      : (() => {
          const [y, m] = month.split("-").map(Number);
          const lastDay = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
          return `${month}-${String(lastDay).padStart(2, "0")}`;
        })();

  const departmentFilter =
    typeof req.query.departmentId === "string" && req.query.departmentId.trim()
      ? req.query.departmentId.trim()
      : undefined;

  const effectiveCalendar = await resolveEffectiveWorkCalendar(membership.organizationId);
  const holidays = (effectiveCalendar.holidays ?? []).filter(
    (h) => h.date >= startDate && h.date <= endDate,
  );

  const employees = process.env.DATABASE_URL
    ? await db
        .select()
        .from(employeesTable)
        .where(eq(employeesTable.organizationId, membership.organizationId))
    : DEMO_EMPLOYEES_LIST;

  const empMap = new Map(employees.map((e) => [e.id, e]));
  const deptMap = new Map(DEMO_DEPARTMENTS_LIST.map((d) => [d.id, d]));

  const policies = process.env.DATABASE_URL
    ? await db
        .select()
        .from(leavePoliciesTable)
        .where(eq(leavePoliciesTable.organizationId, membership.organizationId))
    : DEMO_LEAVE_POLICIES;
  const policyNameMap = new Map(policies.map((p) => [p.code, p.name]));

  const leaveRows = process.env.DATABASE_URL
    ? await db
        .select()
        .from(leaveRequestsTable)
        .where(
          and(
            eq(leaveRequestsTable.organizationId, membership.organizationId),
            inArray(leaveRequestsTable.status, ["approved", "pending"]),
            lte(leaveRequestsTable.startDate, endDate),
            gte(leaveRequestsTable.endDate, startDate),
          ),
        )
    : DEMO_LEAVE_STORE.filter(
        (r) =>
          (r.status === "approved" || r.status === "pending") &&
          dateOnly(r.startDate) <= endDate &&
          dateOnly(r.endDate) >= startDate,
      );

  const isHrOrAdmin = (
    [
      PEOPLEOS_ROLES.hrAdmin,
      PEOPLEOS_ROLES.hrDirector,
      PEOPLEOS_ROLES.hrManager,
      PEOPLEOS_ROLES.systemAdmin,
    ] as readonly string[]
  ).includes(membership.role);

  const isManager = (
    [
      PEOPLEOS_ROLES.departmentManager,
      PEOPLEOS_ROLES.productionSupervisor,
      PEOPLEOS_ROLES.warehouseSupervisor,
      PEOPLEOS_ROLES.salesManager,
    ] as readonly string[]
  ).includes(membership.role);

  const callerEmp = membership.employeeId ? empMap.get(membership.employeeId) : null;
  const callerDeptId = callerEmp?.departmentId ?? null;

  const entries: Array<{
    id: string;
    employeeId: string;
    employeeName: string;
    departmentId: string | null;
    departmentName: string;
    startDate: string;
    endDate: string;
    days: number;
    status: "approved" | "pending";
    displayType: string;
    reason: string | null;
    isOwn: boolean;
  }> = [];

  for (const row of leaveRows) {
    const emp = empMap.get(row.employeeId);
    if (departmentFilter && emp?.departmentId !== departmentFilter) {
      continue;
    }

    const isOwn = Boolean(membership.employeeId && row.employeeId === membership.employeeId);
    const rawType = row.leaveType;
    const DEFAULT_LEAVE_TYPE_LABELS: Record<string, string> = {
      annual: "Annual Leave",
      sick: "Sick Leave",
      parental: "Paternity Leave",
      paternity: "Paternity Leave",
      maternity: "Maternity Leave",
      compassionate: "Compassionate Leave",
      unpaid: "Unpaid Leave",
    };
    const policyName =
      policyNameMap.get(rawType) ??
      DEFAULT_LEAVE_TYPE_LABELS[rawType.toLowerCase()] ??
      (rawType.charAt(0).toUpperCase() + rawType.slice(1) + " Leave");

    const isSensitive =
      /sick|compassionate|medical|bereavement/i.test(rawType) ||
      /sick|compassionate|medical|bereavement/i.test(policyName);

    let displayType: string;
    let reason: string | null = null;

    if (isOwn || isHrOrAdmin) {
      displayType = policyName;
      reason = row.reason ?? null;
    } else if (isManager) {
      const inDept = callerDeptId && emp?.departmentId === callerDeptId;
      if (inDept) {
        if (isSensitive) {
          displayType = "Leave";
          reason = null;
        } else {
          displayType = policyName;
          reason = row.reason ?? null;
        }
      } else {
        displayType = "Away";
        reason = null;
      }
    } else {
      displayType = "Away";
      reason = null;
    }

    const dept = emp?.departmentId ? deptMap.get(emp.departmentId) : null;
    const rowEmpName =
      "employeeName" in row && typeof row.employeeName === "string"
        ? row.employeeName
        : "Employee";

    entries.push({
      id: row.id,
      employeeId: row.employeeId,
      employeeName: emp ? `${emp.firstName} ${emp.lastName}` : rowEmpName,
      departmentId: emp?.departmentId ?? null,
      departmentName: dept?.name ?? "General",
      startDate: dateOnly(row.startDate),
      endDate: dateOnly(row.endDate),
      days: row.days,
      status: row.status as "approved" | "pending",
      displayType,
      reason,
      isOwn,
    });
  }

  entries.sort((a, b) => a.startDate.localeCompare(b.startDate));

  res.json({
    period: {
      month,
      startDate,
      endDate,
    },
    workCalendar: {
      timezone: effectiveCalendar.timezone,
      workdays: effectiveCalendar.workdays,
      shiftStartTime: effectiveCalendar.shiftStartTime,
      shiftEndTime: effectiveCalendar.shiftEndTime,
    },
    holidays,
    entries,
    summary: {
      totalEmployeesOnLeave: new Set(entries.map((e) => e.employeeId)).size,
      approvedCount: entries.filter((e) => e.status === "approved").length,
      pendingCount: entries.filter((e) => e.status === "pending").length,
      holidaysCount: holidays.length,
    },
    viewMode: isHrOrAdmin ? "hr" : isManager ? "manager" : "peer",
  });
});

async function evaluateLeaveRecommendation(params: {
  organizationId: string;
  employeeId: string | null | undefined;
  leaveTypeCode: string;
  startDate: string;
  endDate: string;
  days: number;
  excludeRequestId?: string;
}): Promise<LeaveRecommendation> {
  const year = Number(params.startDate.slice(0, 4)) || new Date().getUTCFullYear();
  const asOf = new Date(
    Math.max(new Date(`${params.startDate}T00:00:00.000Z`).getTime(), Date.now()),
  );

  if (!process.env.DATABASE_URL) {
    const policy = DEMO_LEAVE_POLICIES.find(
      (p) => p.organizationId === params.organizationId && p.code === params.leaveTypeCode,
    );
    const emp = params.employeeId
      ? DEMO_EMPLOYEES_LIST.find((e) => e.id === params.employeeId)
      : null;

    const overlapping = DEMO_LEAVE_STORE.filter(
      (r) =>
        r.id !== params.excludeRequestId &&
        (!params.employeeId || r.employeeId === params.employeeId) &&
        (r.status === "approved" || r.status === "pending") &&
        dateOnly(r.startDate) <= params.endDate &&
        dateOnly(r.endDate) >= params.startDate,
    );

    const reservedDays =
      params.employeeId && policy
        ? DEMO_LEAVE_STORE.filter(
            (r) =>
              r.id !== params.excludeRequestId &&
              r.employeeId === params.employeeId &&
              r.leaveType === policy.code &&
              (r.status === "approved" || r.status === "pending"),
          ).reduce(
            (sum, r) => sum + businessDaysForYear(dateOnly(r.startDate), dateOnly(r.endDate), year),
            0,
          )
        : 0;

    const accruedDays = policy ? accruedDaysForYear(policy, year, asOf) : 0;
    const deptEmps = emp
      ? DEMO_EMPLOYEES_LIST.filter((e) => e.departmentId === emp.departmentId && e.status !== "former")
      : [];
    const deptIds = new Set(deptEmps.map((e) => e.id));
    const deptAway = new Set(
      DEMO_LEAVE_STORE.filter(
        (r) =>
          r.id !== params.excludeRequestId &&
          r.employeeId !== params.employeeId &&
          deptIds.has(r.employeeId) &&
          (r.status === "approved" || r.status === "pending") &&
          dateOnly(r.startDate) <= params.endDate &&
          dateOnly(r.endDate) >= params.startDate,
      ).map((r) => r.employeeId),
    );

    return adviseOnLeaveRequest({
      leaveTypeCode: params.leaveTypeCode,
      leaveTypeName: policy?.name ?? params.leaveTypeCode,
      policyActive: Boolean(policy?.active),
      requestedDays: params.days,
      startDate: params.startDate,
      endDate: params.endDate,
      availableDays: accruedDays - reservedDays,
      hasOverlap: overlapping.length > 0,
      departmentTotalCount: deptEmps.length || 1,
      departmentAbsentCount: deptAway.size,
    });
  }

  const [policy] = await db
    .select()
    .from(leavePoliciesTable)
    .where(
      and(
        eq(leavePoliciesTable.organizationId, params.organizationId),
        eq(leavePoliciesTable.code, params.leaveTypeCode),
      ),
    )
    .limit(1);

  const employees = await db
    .select({ id: employeesTable.id, departmentId: employeesTable.departmentId, status: employeesTable.status })
    .from(employeesTable)
    .where(eq(employeesTable.organizationId, params.organizationId));

  const emp = params.employeeId ? employees.find((e) => e.id === params.employeeId) : null;
  const activeLeaveRows = await db
    .select()
    .from(leaveRequestsTable)
    .where(
      and(
        eq(leaveRequestsTable.organizationId, params.organizationId),
        inArray(leaveRequestsTable.status, ["approved", "pending"]),
      ),
    );

  const overlapping = activeLeaveRows.filter(
    (r) =>
      r.id !== params.excludeRequestId &&
      (!params.employeeId || r.employeeId === params.employeeId) &&
      dateOnly(r.startDate) <= params.endDate &&
      dateOnly(r.endDate) >= params.startDate,
  );

  const reservedDays =
    params.employeeId && policy
      ? activeLeaveRows
          .filter(
            (r) =>
              r.id !== params.excludeRequestId &&
              r.employeeId === params.employeeId &&
              r.leaveType === policy.code,
          )
          .reduce(
            (sum, r) => sum + businessDaysForYear(dateOnly(r.startDate), dateOnly(r.endDate), year),
            0,
          )
      : 0;

  const accruedDays = policy ? accruedDaysForYear(policy, year, asOf) : 0;
  const deptEmps = emp
    ? employees.filter((e) => e.departmentId === emp.departmentId && e.status !== "former")
    : [];
  const deptIds = new Set(deptEmps.map((e) => e.id));
  const deptAway = new Set(
    activeLeaveRows
      .filter(
        (r) =>
          r.id !== params.excludeRequestId &&
          r.employeeId !== params.employeeId &&
          deptIds.has(r.employeeId) &&
          dateOnly(r.startDate) <= params.endDate &&
          dateOnly(r.endDate) >= params.startDate,
      )
      .map((r) => r.employeeId),
  );

  return adviseOnLeaveRequest({
    leaveTypeCode: params.leaveTypeCode,
    leaveTypeName: policy?.name ?? params.leaveTypeCode,
    policyActive: Boolean(policy?.active),
    requestedDays: params.days,
    startDate: params.startDate,
    endDate: params.endDate,
    availableDays: accruedDays - reservedDays,
    hasOverlap: overlapping.length > 0,
    departmentTotalCount: deptEmps.length || 1,
    departmentAbsentCount: deptAway.size,
  });
}

router.post("/leave-requests/:requestId/recommend", async (req, res): Promise<void> => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;
  const requestId = String(req.params.requestId ?? "");

  if (!process.env.DATABASE_URL) {
    const target = DEMO_LEAVE_STORE.find((r) => r.id === requestId);
    if (!target) {
      res.status(404).json({ error: "Leave request not found." });
      return;
    }
    if (
      membership.role === PEOPLEOS_ROLES.employee &&
      membership.employeeId &&
      target.employeeId !== membership.employeeId
    ) {
      res.status(403).json({ error: "You cannot view recommendations for this leave request." });
      return;
    }
    const recommendation = await evaluateLeaveRecommendation({
      organizationId: membership.organizationId,
      employeeId: target.employeeId,
      leaveTypeCode: target.leaveType,
      startDate: dateOnly(target.startDate),
      endDate: dateOnly(target.endDate),
      days: target.days,
      excludeRequestId: target.id,
    });
    res.json({ requestId: target.id, status: target.status, recommendation });
    return;
  }

  const [request] = await db
    .select()
    .from(leaveRequestsTable)
    .where(
      and(
        eq(leaveRequestsTable.id, requestId),
        eq(leaveRequestsTable.organizationId, membership.organizationId),
      ),
    )
    .limit(1);
  if (!request) {
    res.status(404).json({ error: "Leave request not found." });
    return;
  }
  if (
    membership.role === PEOPLEOS_ROLES.employee &&
    membership.employeeId &&
    request.employeeId !== membership.employeeId
  ) {
    res.status(403).json({ error: "You cannot view recommendations for this leave request." });
    return;
  }
  const recommendation = await evaluateLeaveRecommendation({
    organizationId: membership.organizationId,
    employeeId: request.employeeId,
    leaveTypeCode: request.leaveType,
    startDate: dateOnly(request.startDate),
    endDate: dateOnly(request.endDate),
    days: request.days,
    excludeRequestId: request.id,
  });
  res.json({ requestId: request.id, status: request.status, recommendation });
});

router.post("/leave-requests/:requestId/cancel", async (req, res): Promise<void> => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;
  const requestId = String(req.params.requestId ?? "");
  const isApprover = approverRoles.includes(membership.role);

  if (!process.env.DATABASE_URL) {
    const target = DEMO_LEAVE_STORE.find((r) => r.id === requestId);
    if (!target) {
      res.status(404).json({ error: "Leave request not found." });
      return;
    }
    const isOwner = Boolean(membership.employeeId && target.employeeId === membership.employeeId);
    if (!isOwner && !isApprover) {
      res.status(403).json({ error: "You do not have permission to cancel this leave request." });
      return;
    }
    if (target.status !== "pending" && target.status !== "approved") {
      res.status(409).json({ error: `Cannot cancel a leave request with status '${target.status}'.` });
      return;
    }
    const prevStatus = target.status;
    target.status = "cancelled";
    target.decidedAt = new Date();
    const cancelYear = Number(dateOnly(target.startDate).slice(0, 4)) || new Date().getUTCFullYear();
    await postLeaveLedgerTransaction({
      organizationId: membership.organizationId,
      employeeId: target.employeeId,
      leaveTypeCode: target.leaveType,
      leaveYear: cancelYear,
      entryType: prevStatus === "approved" ? "cancellation_reversal" : "reservation_release",
      deltaHundredths: -daysToHundredths(target.days),
      leaveRequestId: target.id,
      reason: `Reversed ${prevStatus} leave request (${target.days} days) upon cancellation`,
      idempotencyKey: `cancel-${target.id}`,
      createdByUserId: membership.userId,
    });
    try {
      await recordAuditEvent({
        organizationId: membership.organizationId,
        actorUserId: membership.userId,
        actor: membership.role,
        action: "leave_request_cancelled",
        targetType: "leave_request",
        targetId: target.id,
        summary: `Cancelled ${prevStatus} ${target.leaveType} leave request (${target.days} days) for ${target.employeeName}; balance reservation reversed.`,
        correlationId: req.correlationId,
        critical: true,
        isDemo: true,
      });
    } catch (err) {
      target.status = prevStatus;
      throw err;
    }
    res.json(DecideLeaveRequestResponse.parse(target));
    return;
  }

  const [request] = await db
    .select()
    .from(leaveRequestsTable)
    .where(
      and(
        eq(leaveRequestsTable.id, requestId),
        eq(leaveRequestsTable.organizationId, membership.organizationId),
      ),
    )
    .limit(1);
  if (!request) {
    res.status(404).json({ error: "Leave request not found." });
    return;
  }
  const isOwner =
    request.createdByUserId === membership.userId ||
    Boolean(membership.employeeId && request.employeeId === membership.employeeId);
  if (!isOwner && !isApprover) {
    res.status(403).json({ error: "You do not have permission to cancel this leave request." });
    return;
  }
  if (request.status !== "pending" && request.status !== "approved") {
    res.status(409).json({ error: `Cannot cancel a leave request with status '${request.status}'.` });
    return;
  }
  const updated = await db.transaction(async (tx) => {
    const [result] = await tx
      .update(leaveRequestsTable)
      .set({
        status: "cancelled",
        decidedAt: new Date(),
      })
      .where(
        and(
          eq(leaveRequestsTable.id, request.id),
          eq(leaveRequestsTable.organizationId, membership.organizationId),
        ),
      )
      .returning();
    if (!result) return null;
    const cancelYear = Number(dateOnly(request.startDate).slice(0, 4)) || new Date().getUTCFullYear();
    await postLeaveLedgerTransaction({
      organizationId: membership.organizationId,
      employeeId: request.employeeId,
      leaveTypeCode: request.leaveType,
      leaveYear: cancelYear,
      entryType: request.status === "approved" ? "cancellation_reversal" : "reservation_release",
      deltaHundredths: -daysToHundredths(request.days),
      leaveRequestId: request.id,
      reason: `Reversed ${request.status} leave request (${request.days} days) upon cancellation`,
      idempotencyKey: `cancel-${request.id}`,
      createdByUserId: membership.userId,
      tx: tx as unknown as typeof db,
    });
    await tx.insert(auditEventsTable).values({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "leave_request_cancelled",
      targetType: "leave_request",
      targetId: request.id,
      summary: `Cancelled ${request.status} ${request.leaveType} leave request (${request.days} days); balance reversed.`,
      isDemo: request.isDemo,
    });
    return result;
  });
  if (!updated) {
    res.status(409).json({ error: "Leave request could not be cancelled." });
    return;
  }
  const [response] = await serializeRequests(membership.organizationId, [updated]);
  res.json(DecideLeaveRequestResponse.parse(response));
});

async function fetchLeavePoliciesForOrg(organizationId: string): Promise<
  Array<{
    id: string;
    code: string;
    name: string;
    entitlementDays: number;
    accrualMethod: string;
    active: boolean;
  }>
> {
  if (!process.env.DATABASE_URL) {
    return DEMO_LEAVE_POLICIES.filter(
      (p) => p.organizationId === organizationId || p.organizationId === "rekker-demo",
    );
  }
  const rows = await db
    .select()
    .from(leavePoliciesTable)
    .where(eq(leavePoliciesTable.organizationId, organizationId))
    .orderBy(leavePoliciesTable.name);
  return rows;
}

// GET /api/leave/ledger — Append-only leave entitlement and deduction ledger
router.get("/leave/ledger", async (req, res) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const privilegedLedgerRoles: readonly string[] = [
    PEOPLEOS_ROLES.hrAdmin,
    PEOPLEOS_ROLES.hrManager,
    PEOPLEOS_ROLES.systemAdmin,
    PEOPLEOS_ROLES.departmentManager,
    PEOPLEOS_ROLES.auditor,
  ];
  const isPrivileged = privilegedLedgerRoles.includes(membership.role);

  const requestedEmployeeId =
    typeof req.query.employeeId === "string" && req.query.employeeId.trim()
      ? req.query.employeeId.trim()
      : undefined;

  if (!isPrivileged && !membership.employeeId) {
    res.json({ items: [], total: 0 });
    return;
  }

  const scopedEmployeeId = isPrivileged
    ? requestedEmployeeId
    : membership.employeeId ?? undefined;

  const leaveYear =
    typeof req.query.leaveYear === "string" && /^\d{4}$/.test(req.query.leaveYear)
      ? Number(req.query.leaveYear)
      : undefined;
  const limit =
    typeof req.query.limit === "string" && Number.isFinite(Number(req.query.limit))
      ? Math.max(1, Math.min(500, Number(req.query.limit)))
      : 100;

  const items = await listLeaveLedgerEntries({
    organizationId: membership.organizationId,
    employeeId: scopedEmployeeId,
    leaveYear,
    limit,
  });

  res.json({ items, total: items.length });
});

// POST /api/leave/ledger/adjust — Admin append-only opening balance / carry-forward / adjustment entry
router.post("/leave/ledger/adjust", async (req, res) => {
  const membership = await requireRoles(req, res, [
    PEOPLEOS_ROLES.hrAdmin,
    PEOPLEOS_ROLES.hrManager,
    PEOPLEOS_ROLES.systemAdmin,
  ]);
  if (!membership) return;

  const {
    employeeId,
    leaveTypeCode,
    leaveYear,
    entryType = "adjustment",
    deltaDays,
    reason,
    idempotencyKey,
  } = req.body ?? {};

  if (!employeeId || typeof employeeId !== "string") {
    res.status(400).json({ error: "employeeId is required." });
    return;
  }
  if (!leaveTypeCode || typeof leaveTypeCode !== "string") {
    res.status(400).json({ error: "leaveTypeCode is required." });
    return;
  }
  const numericYear = Number(leaveYear ?? new Date().getUTCFullYear());
  if (!Number.isInteger(numericYear) || numericYear < 2000 || numericYear > 2100) {
    res.status(400).json({ error: "Valid leaveYear is required." });
    return;
  }
  const numericDeltaDays = Number(deltaDays);
  if (!Number.isFinite(numericDeltaDays) || numericDeltaDays === 0) {
    res.status(400).json({ error: "Non-zero deltaDays is required." });
    return;
  }
  if (!reason || typeof reason !== "string" || reason.trim().length < 5) {
    res.status(400).json({ error: "Audit reason (at least 5 characters) is required." });
    return;
  }

  const allowedTypes = [
    "opening_balance",
    "annual_entitlement",
    "monthly_accrual",
    "carry_forward_credit",
    "adjustment",
    "historical_migration",
  ] as const;
  const resolvedEntryType = allowedTypes.includes(
    entryType as (typeof allowedTypes)[number],
  )
    ? (entryType as (typeof allowedTypes)[number])
    : null;
  if (!resolvedEntryType) {
    res.status(400).json({
      error: `entryType must be one of: ${allowedTypes.join(", ")}.`,
    });
    return;
  }

  const policies = await fetchLeavePoliciesForOrg(membership.organizationId);
  const matchedPolicy = policies.find(
    (p) =>
      p.code.toLowerCase() === leaveTypeCode.trim().toLowerCase() ||
      p.name.toLowerCase() === leaveTypeCode.trim().toLowerCase(),
  );

  const resolvedTypeCode = matchedPolicy?.code ?? leaveTypeCode.trim().toLowerCase();
  const txResult = await postLeaveLedgerTransaction({
    organizationId: membership.organizationId,
    employeeId: employeeId.trim(),
    leaveTypeCode: resolvedTypeCode,
    leaveYear: numericYear,
    entryType: resolvedEntryType,
    deltaHundredths: daysToHundredths(numericDeltaDays),
    reason: reason.trim().slice(0, 400),
    idempotencyKey:
      typeof idempotencyKey === "string" && idempotencyKey.trim()
        ? idempotencyKey.trim().slice(0, 120)
        : `manual-${membership.userId}-${crypto.randomUUID()}`,
    createdByUserId: membership.userId,
    entitlementDays: matchedPolicy?.entitlementDays ?? 21,
    accrualMethod: matchedPolicy?.accrualMethod ?? "annual",
  });

  if (txResult.applied) {
    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "leave_ledger_adjusted",
      targetType: "leave_balance",
      targetId: `${employeeId.trim()}:${resolvedTypeCode}:${numericYear}`,
      summary: `${resolvedEntryType} (${numericDeltaDays > 0 ? `+${numericDeltaDays}` : numericDeltaDays}d) for ${employeeId.trim()}: ${reason.trim()}. New available: ${hundredthsToWholeDays(txResult.balance.availableHundredths)}d`,
    });
  }

  res.status(txResult.applied ? 201 : 200).json({
    applied: txResult.applied,
    balance: {
      employeeId: txResult.balance.employeeId,
      leaveTypeCode: txResult.balance.leaveTypeCode,
      leaveYear: txResult.balance.leaveYear,
      entitledDays: hundredthsToWholeDays(txResult.balance.entitledHundredths),
      accruedDays: hundredthsToWholeDays(txResult.balance.accruedHundredths),
      usedDays: hundredthsToWholeDays(txResult.balance.usedHundredths),
      pendingDays: hundredthsToWholeDays(txResult.balance.pendingHundredths),
      availableDays: hundredthsToWholeDays(txResult.balance.availableHundredths),
      carriedForwardDays: hundredthsToWholeDays(txResult.balance.carriedForwardHundredths),
    },
  });
});

// GET /api/leave/statutory-reference — Verifiable Kenyan Employment Act 2007 statutory rules
router.get("/leave/statutory-reference", async (req, res) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const sourceUrl =
    "https://new.kenyalaw.org/akn/ke/act/2007/11/eng%402024-04-26";
  const policies = await fetchLeavePoliciesForOrg(membership.organizationId);
  const policyChecks = policies.map((p) => {
    const check = validateKenyaStatutoryLeaveFloor({
      name: p.name,
      code: p.code,
      entitlementDays: p.entitlementDays,
    });
    return {
      policyId: p.id,
      code: p.code,
      name: p.name,
      entitlementDays: p.entitlementDays,
      compliant: check.valid,
      warningCode: check.code,
      message: check.message,
    };
  });

  res.json({
    jurisdiction: "Kenya",
    primaryStatute: "Employment Act 2007 (Cap 226)",
    sourceUrl,
    requiresLegalReviewOnAmendments: true,
    statutoryMinimums: [
      {
        code: "annual",
        section: "s.28(1)(a)",
        minimumDays: 21,
        unit: "working_days",
        note: "Not less than 21 working days of leave with full pay after every 12 consecutive months of service.",
      },
      {
        code: "maternity",
        section: "s.29(1)",
        minimumDays: 90,
        unit: "calendar_days",
        note: "3 months maternity leave with full pay.",
      },
      {
        code: "paternity",
        section: "s.29(8)",
        minimumDays: 14,
        unit: "calendar_days",
        note: "2 weeks paternity leave with full pay.",
      },
      {
        code: "sick",
        section: "s.30(1)",
        minimumDays: 14,
        unit: "calendar_days",
        note: "After 2 consecutive months of service: minimum 7 days full pay plus 7 days half pay per 12-month period.",
        requiresLegalReview: true,
      },
    ],
    configuredPolicyChecks: policyChecks,
  });
});

export default router;
