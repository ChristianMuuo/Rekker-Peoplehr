import { PERMISSIONS, type PermissionKey } from "@workspace/authz";

export interface GovernedMetricDefinition {
  id: string;
  name: string;
  domain: "workforce" | "leave" | "payroll" | "operations" | "safety" | "brands";
  description: string;
  unit: "count" | "percent" | "kes" | "days";
  owner: string;
  requiredPermission: PermissionKey;
  dimensions: readonly string[];
  freshness: "real_time" | "per_run" | "daily";
  minimumGroupSize: number;
  formulaNote: string;
}

export interface MetricProvenance {
  metricIds: string[];
  asOf: string;
  rowCount: number;
  filters: Record<string, string | number | boolean | null>;
  minimumGroupSizeEnforced: number;
  sourceMode: "postgres" | "sandbox_demo";
}

export interface ComputedMetricResult {
  definition: GovernedMetricDefinition;
  value: number | null;
  suppressedSmallGroup: boolean;
  suppressionReason?: string;
  breakdown?: Array<{ label: string; value: number; suppressed?: boolean }>;
  provenance: MetricProvenance;
}

export const GOVERNED_METRICS: readonly GovernedMetricDefinition[] = [
  {
    id: "workforce_headcount_total",
    name: "Total Workforce Headcount",
    domain: "workforce",
    description: "All non-former employee records active, on probation, on leave, or suspended within tenant scope.",
    unit: "count",
    owner: "Head of People & Culture",
    requiredPermission: PERMISSIONS.EMPLOYEES_READ,
    dimensions: ["department", "location", "employmentType", "status"],
    freshness: "real_time",
    minimumGroupSize: 3,
    formulaNote: "COUNT(employees WHERE status != 'former')",
  },
  {
    id: "workforce_active_count",
    name: "Active Duty Employees",
    domain: "workforce",
    description: "Employees currently in active status excluding on_leave and former staff.",
    unit: "count",
    owner: "Head of People & Culture",
    requiredPermission: PERMISSIONS.EMPLOYEES_READ,
    dimensions: ["department", "location"],
    freshness: "real_time",
    minimumGroupSize: 3,
    formulaNote: "COUNT(employees WHERE status = 'active')",
  },
  {
    id: "leave_pending_approvals",
    name: "Pending Leave Approvals",
    domain: "leave",
    description: "Submitted leave requests awaiting manager or HR decision within requester approval scope.",
    unit: "count",
    owner: "People Operations",
    requiredPermission: PERMISSIONS.LEAVE_READ,
    dimensions: ["department", "leaveType"],
    freshness: "real_time",
    minimumGroupSize: 1,
    formulaNote: "COUNT(leave_requests WHERE status = 'pending')",
  },
  {
    id: "payroll_gross_monthly_kes",
    name: "Monthly Gross Payroll Cost",
    domain: "payroll",
    description: "Sum of gross earnings across all employees included in the latest reviewed/approved/disbursed payroll run.",
    unit: "kes",
    owner: "Finance Manager & Payroll Controller",
    requiredPermission: PERMISSIONS.PAYROLL_READ,
    dimensions: ["period", "department", "brand"],
    freshness: "per_run",
    minimumGroupSize: 3,
    formulaNote: "SUM(payroll_items.gross_pay) reconciled to GL debit line 6100",
  },
  {
    id: "payroll_employer_statutory_kes",
    name: "Employer Statutory Contributions (NSSF + AHL + NITA)",
    domain: "payroll",
    description: "Total employer-borne Kenyan statutory obligations including NSSF match, AHL 1.5%, and NITA KES 50/employee.",
    unit: "kes",
    owner: "Finance Manager & Payroll Controller",
    requiredPermission: PERMISSIONS.PAYROLL_READ,
    dimensions: ["period", "statutoryType"],
    freshness: "per_run",
    minimumGroupSize: 3,
    formulaNote: "SUM(employer_nssf + employer_ahl + nita_levy)",
  },
  {
    id: "workforce_casual_conversion_alerts",
    name: "Casual-to-Term Service Threshold Alerts",
    domain: "workforce",
    description: "Casual workers approaching or exceeding 90 days continuous service under Kenyan Employment Act s.37 review.",
    unit: "count",
    owner: "HR Compliance Officer",
    requiredPermission: PERMISSIONS.EMPLOYEES_READ,
    dimensions: ["department", "location"],
    freshness: "daily",
    minimumGroupSize: 1,
    formulaNote: "COUNT(employees WHERE employment_type = 'casual' AND tenure_days >= 75)",
  },
  {
    id: "operations_shift_coverage_pct",
    name: "Shift Staffing Coverage Rate",
    domain: "operations",
    description: "Percentage of scheduled plant, warehouse, fleet, and sales positions staffed with leave-cleared personnel.",
    unit: "percent",
    owner: "Plant Operations Director",
    requiredPermission: PERMISSIONS.WORKFORCE_ERP_READ,
    dimensions: ["unitType", "shiftDate"],
    freshness: "real_time",
    minimumGroupSize: 3,
    formulaNote: "(present_eligible / required_roster_slots) * 100",
  },
  {
    id: "safety_osh_open_incidents",
    name: "Open OSH Incidents & Near-Misses",
    domain: "safety",
    description: "Workplace safety incidents and near-misses under investigation under Kenya OSHA 2007.",
    unit: "count",
    owner: "OSH Safety Officer",
    requiredPermission: PERMISSIONS.OSH_READ,
    dimensions: ["site", "severity", "incidentType"],
    freshness: "real_time",
    minimumGroupSize: 3,
    formulaNote: "COUNT(osh_incidents WHERE status IN ('reported', 'investigating'))",
  },
  {
    id: "brands_labour_cost_allocation_kes",
    name: "Brand & Line Labour Cost Allocation",
    domain: "brands",
    description: "Monthly payroll gross and employer statutory cost allocated across Rekker Brands (Saffron Milan, Bio Saff, Cornells, PetCare).",
    unit: "kes",
    owner: "Finance & Commercial Brand Leads",
    requiredPermission: PERMISSIONS.BRANDS_READ,
    dimensions: ["brandCode", "department", "period"],
    freshness: "per_run",
    minimumGroupSize: 3,
    formulaNote: "SUM(employee_total_employer_cost * brand_allocation_pct)",
  },
] as const;

export function getMetricDefinition(metricId: string): GovernedMetricDefinition | undefined {
  return GOVERNED_METRICS.find((m) => m.id === metricId);
}

export function listPermittedMetrics(grantedPermissions: readonly PermissionKey[]): GovernedMetricDefinition[] {
  const permSet = new Set(grantedPermissions);
  return GOVERNED_METRICS.filter((m) => permSet.has(m.requiredPermission));
}

export function applyMinimumGroupThreshold<T extends { label: string; count: number; value: number }>(
  rows: readonly T[],
  minimumGroupSize: number,
): Array<T & { suppressed: boolean }> {
  return rows.map((row) => ({
    ...row,
    suppressed: row.count > 0 && row.count < minimumGroupSize,
    value: row.count > 0 && row.count < minimumGroupSize ? 0 : row.value,
  }));
}
