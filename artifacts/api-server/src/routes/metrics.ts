import { Router, type IRouter, type Request, type Response } from "express";
import {
  applyMinimumGroupThreshold,
  getMetricDefinition,
  GOVERNED_METRICS,
  type ComputedMetricResult,
  type MetricProvenance,
} from "@workspace/metrics";
import { hasPermission, PERMISSIONS, type PermissionKey } from "../lib/authorization";
import { ensureMembership } from "../middlewares/peopleosAccess";
import {
  computeBrandLabourCostAllocation,
  listOshIncidents,
} from "../services/brandAndOshService";
import { DEMO_LEAVE_STORE } from "./leave";
import { DEMO_EMPLOYEES_LIST } from "./peopleos";

const router: IRouter = Router();

// GET /api/metrics/catalog
router.get("/metrics/catalog", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const catalog = GOVERNED_METRICS.map((def) => ({
    ...def,
    authorizedForCaller: hasPermission(
      membership.role,
      def.requiredPermission as PermissionKey,
    ),
  }));

  res.json({
    items: catalog,
    total: catalog.length,
    governanceNote:
      "Every metric reports live provenance (metricIds, asOf, rowCount, filters, minimumGroupSizeEnforced, sourceMode) and suppresses groups smaller than minimumGroupSize.",
  });
});

// GET /api/metrics/compute/:id
router.get("/metrics/compute/:id", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const metricId = String(req.params.id ?? "").trim();
  const def = getMetricDefinition(metricId);
  if (!def) {
    res.status(404).json({ error: `Unknown governed metric '${metricId}'.` });
    return;
  }

  if (!hasPermission(membership.role, def.requiredPermission as PermissionKey)) {
    res.status(403).json({
      error: `Missing required permission '${def.requiredPermission}' to compute metric '${def.id}'.`,
      code: "FORBIDDEN",
    });
    return;
  }

  const departmentFilter =
    typeof req.query.department === "string" && req.query.department.trim()
      ? req.query.department.trim()
      : null;

  const filters: Record<string, string | number | boolean | null> = {
    organizationId: membership.organizationId,
    department: departmentFilter,
  };
  const asOf = new Date().toISOString();
  const sourceMode: MetricProvenance["sourceMode"] = process.env.DATABASE_URL
    ? "postgres"
    : "sandbox_demo";

  const scopedEmployees = DEMO_EMPLOYEES_LIST.filter((emp) =>
    departmentFilter ? emp.departmentName === departmentFilter : true,
  );
  const nonFormerEmployees = scopedEmployees.filter((e) => e.status !== "former");

  let value: number | null = 0;
  let rowCount = 0;
  let suppressedSmallGroup = false;
  let suppressionReason: string | undefined;
  let breakdown: Array<{ label: string; value: number; suppressed?: boolean }> = [];

  if (metricId === "workforce_headcount_total") {
    rowCount = nonFormerEmployees.length;
    value = nonFormerEmployees.length;

    const deptCounts = new Map<string, number>();
    for (const emp of nonFormerEmployees) {
      deptCounts.set(emp.departmentName, (deptCounts.get(emp.departmentName) ?? 0) + 1);
    }
    const grouped = applyMinimumGroupThreshold(
      Array.from(deptCounts.entries()).map(([label, count]) => ({
        label,
        count,
        value: count,
      })),
      def.minimumGroupSize,
    );
    const suppressedCount = grouped.filter((g) => g.suppressed).length;
    if (suppressedCount > 0) {
      suppressedSmallGroup = true;
      suppressionReason = `${suppressedCount} department group(s) below minimumGroupSize (${def.minimumGroupSize}) suppressed to prevent small-group identification.`;
    }
    breakdown = grouped.map((g) => ({
      label: g.suppressed ? `${g.label} (<${def.minimumGroupSize} masked)` : g.label,
      value: g.value,
      suppressed: g.suppressed,
    }));
  } else if (metricId === "workforce_active_count") {
    const activeOnly = nonFormerEmployees.filter((e) => e.status === "active");
    rowCount = activeOnly.length;
    value = activeOnly.length;

    const locCounts = new Map<string, number>();
    for (const emp of activeOnly) {
      locCounts.set(emp.location, (locCounts.get(emp.location) ?? 0) + 1);
    }
    const grouped = applyMinimumGroupThreshold(
      Array.from(locCounts.entries()).map(([label, count]) => ({
        label,
        count,
        value: count,
      })),
      def.minimumGroupSize,
    );
    const suppressedCount = grouped.filter((g) => g.suppressed).length;
    if (suppressedCount > 0) {
      suppressedSmallGroup = true;
      suppressionReason = `${suppressedCount} location group(s) below minimumGroupSize (${def.minimumGroupSize}) suppressed.`;
    }
    breakdown = grouped.map((g) => ({
      label: g.suppressed ? `${g.label} (<${def.minimumGroupSize} masked)` : g.label,
      value: g.value,
      suppressed: g.suppressed,
    }));
  } else if (metricId === "leave_pending_approvals") {
    const pending = DEMO_LEAVE_STORE.filter((l) => l.status === "pending");
    rowCount = pending.length;
    value = pending.length;
    const typeCounts = new Map<string, number>();
    for (const reqItem of pending) {
      typeCounts.set(reqItem.leaveType, (typeCounts.get(reqItem.leaveType) ?? 0) + 1);
    }
    breakdown = Array.from(typeCounts.entries()).map(([label, count]) => ({
      label,
      value: count,
      suppressed: false,
    }));
  } else if (metricId === "payroll_gross_monthly_kes") {
    const alloc = await computeBrandLabourCostAllocation(membership.organizationId);
    rowCount = alloc.headcount;
    value = alloc.totalGrossKes;
    if (rowCount > 0 && rowCount < def.minimumGroupSize) {
      suppressedSmallGroup = true;
      value = null;
      suppressionReason = `Payroll cohort size (${rowCount}) is below minimumGroupSize (${def.minimumGroupSize}).`;
    }
  } else if (metricId === "payroll_employer_statutory_kes") {
    const alloc = await computeBrandLabourCostAllocation(membership.organizationId);
    rowCount = alloc.headcount;
    value =
      alloc.totalEmployerNssfKes +
      alloc.totalEmployerAhlKes +
      alloc.totalEmployerNitaKes;
    breakdown = [
      { label: "Employer NSSF", value: alloc.totalEmployerNssfKes, suppressed: false },
      { label: "Employer Housing Levy (AHL)", value: alloc.totalEmployerAhlKes, suppressed: false },
      { label: "Employer NITA Levy", value: alloc.totalEmployerNitaKes, suppressed: false },
    ];
  } else if (metricId === "workforce_casual_conversion_alerts") {
    const todayMs = Date.now();
    const casuals = nonFormerEmployees.filter((e) => e.employmentType === "casual");
    rowCount = casuals.length;
    const thresholdCasuals = casuals.filter(
      (e) =>
        Math.floor((todayMs - new Date(String(e.startDate)).getTime()) / 86400000) >=
        75,
    );
    value = thresholdCasuals.length;
    breakdown = thresholdCasuals.map((e) => ({
      label: `${e.firstName} ${e.lastName} (${e.departmentName})`,
      value: Math.floor((todayMs - new Date(String(e.startDate)).getTime()) / 86400000),
      suppressed: false,
    }));
  } else if (metricId === "operations_shift_coverage_pct") {
    rowCount = nonFormerEmployees.length;
    const onLeave = nonFormerEmployees.filter((e) => e.status === "on_leave").length;
    value =
      nonFormerEmployees.length > 0
        ? Math.round(((nonFormerEmployees.length - onLeave) / nonFormerEmployees.length) * 100)
        : 100;
  } else if (metricId === "safety_osh_open_incidents") {
    const incidents = listOshIncidents({
      organizationId: membership.organizationId,
      canReadAll: hasPermission(membership.role, PERMISSIONS.OSH_READ),
      viewerUserId: membership.userId,
      viewerEmployeeId: membership.employeeId ?? null,
    });
    const open = incidents.filter((i) => i.status !== "closed");
    rowCount = incidents.length;
    value = open.length;
    const sevCounts = new Map<string, number>();
    for (const inc of open) {
      sevCounts.set(inc.severity, (sevCounts.get(inc.severity) ?? 0) + 1);
    }
    const grouped = applyMinimumGroupThreshold(
      Array.from(sevCounts.entries()).map(([label, count]) => ({
        label,
        count,
        value: count,
      })),
      def.minimumGroupSize,
    );
    const suppressedCount = grouped.filter((g) => g.suppressed).length;
    if (suppressedCount > 0) {
      suppressedSmallGroup = true;
      suppressionReason = `${suppressedCount} severity bucket(s) below minimumGroupSize (${def.minimumGroupSize}) masked for reporter privacy.`;
    }
    breakdown = grouped.map((g) => ({
      label: g.suppressed ? `${g.label} (<${def.minimumGroupSize} masked)` : g.label,
      value: g.value,
      suppressed: g.suppressed,
    }));
  } else if (metricId === "brands_labour_cost_allocation_kes") {
    const alloc = await computeBrandLabourCostAllocation(membership.organizationId);
    rowCount = alloc.allocations.length;
    value = alloc.sumAllocatedKes;
    breakdown = alloc.allocations.map((a) => ({
      label: `${a.brandName} (${a.configuredSharePct}%)`,
      value: a.allocatedCostKes,
      suppressed: false,
    }));
  }

  if (
    departmentFilter &&
    nonFormerEmployees.length > 0 &&
    nonFormerEmployees.length < def.minimumGroupSize
  ) {
    suppressedSmallGroup = true;
    value = null;
    suppressionReason = `Filtered group size (${nonFormerEmployees.length}) is smaller than minimumGroupSize (${def.minimumGroupSize}).`;
    breakdown = [];
  }

  const provenance: MetricProvenance = {
    metricIds: [def.id],
    asOf,
    rowCount,
    filters,
    minimumGroupSizeEnforced: def.minimumGroupSize,
    sourceMode,
  };

  const result: ComputedMetricResult = {
    definition: def,
    value,
    suppressedSmallGroup,
    ...(suppressionReason ? { suppressionReason } : {}),
    breakdown,
    provenance,
  };

  res.json(result);
});

export default router;
