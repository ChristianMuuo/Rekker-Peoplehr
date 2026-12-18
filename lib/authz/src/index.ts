export const PEOPLEOS_ROLE_KEYS = [
  "employee",
  "department_manager",
  "hr_admin",
  "hr_director",
  "hr_manager",
  "hr_officer",
  "payroll_officer",
  "finance_manager",
  "production_supervisor",
  "warehouse_supervisor",
  "sales_manager",
  "recruiter",
  "read_only_executive",
  "auditor",
  "system_admin",
] as const;

export type PeopleOsRoleKey = (typeof PEOPLEOS_ROLE_KEYS)[number];

export const SCOPE_TYPES = [
  "self",
  "direct_reports",
  "reporting_tree",
  "department",
  "branch",
  "legal_entity",
  "all",
] as const;

export type ScopeType = (typeof SCOPE_TYPES)[number];

export const PERMISSIONS = {
  EMPLOYEES_READ: "employees:read",
  EMPLOYEES_WRITE: "employees:write",
  EMPLOYEES_READ_SENSITIVE: "employees:read_sensitive",
  EMPLOYEES_EXPORT: "employees:export",
  LEAVE_READ: "leave:read",
  LEAVE_REQUEST: "leave:request",
  LEAVE_APPROVE: "leave:approve",
  LEAVE_CONFIGURE_CALENDAR: "leave:configure_calendar",
  PAYROLL_READ: "payroll:read",
  PAYROLL_RUN: "payroll:run",
  PAYROLL_APPROVE: "payroll:approve",
  PAYROLL_DISBURSE: "payroll:disburse",
  PAYROLL_CONFIGURE_STATUTORY: "payroll:configure_statutory",
  PAYROLL_VERIFY_STATUTORY: "payroll:verify_statutory",
  PAYROLL_EXPORT_RETURNS: "payroll:export_returns",
  HR_CASES_READ_OWN: "hr_cases:read_own",
  HR_CASES_CREATE: "hr_cases:create",
  HR_CASES_MANAGE: "hr_cases:manage",
  WORKFORCE_ERP_READ: "workforce_erp:read",
  WORKFORCE_ERP_WRITE: "workforce_erp:write",
  OSH_READ: "osh:read",
  OSH_WRITE: "osh:write",
  BRANDS_READ: "brands:read",
  BRANDS_WRITE: "brands:write",
  AUDIT_READ: "audit:read",
  AUDIT_VERIFY: "audit:verify",
  SETTINGS_MANAGE: "settings:manage",
  DELEGATIONS_MANAGE: "delegations:manage",
  METRICS_READ: "metrics:read",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export interface RoleGrantProfile {
  role: PeopleOsRoleKey;
  label: string;
  defaultScope: ScopeType;
  permissions: readonly PermissionKey[];
  canHoldSensitiveData: boolean;
}

const P = PERMISSIONS;

export const ROLE_PERMISSION_MAP: Record<PeopleOsRoleKey, RoleGrantProfile> = {
  employee: {
    role: "employee",
    label: "Employee (Self-Service)",
    defaultScope: "self",
    permissions: [
      P.EMPLOYEES_READ,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.HR_CASES_READ_OWN,
      P.HR_CASES_CREATE,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: false,
  },
  department_manager: {
    role: "department_manager",
    label: "Department Manager",
    defaultScope: "reporting_tree",
    permissions: [
      P.EMPLOYEES_READ,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.LEAVE_APPROVE,
      P.WORKFORCE_ERP_READ,
      P.OSH_READ,
      P.OSH_WRITE,
      P.BRANDS_READ,
      P.DELEGATIONS_MANAGE,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: false,
  },
  production_supervisor: {
    role: "production_supervisor",
    label: "Production Supervisor",
    defaultScope: "department",
    permissions: [
      P.EMPLOYEES_READ,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.LEAVE_APPROVE,
      P.WORKFORCE_ERP_READ,
      P.WORKFORCE_ERP_WRITE,
      P.OSH_READ,
      P.OSH_WRITE,
      P.BRANDS_READ,
      P.DELEGATIONS_MANAGE,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: false,
  },
  warehouse_supervisor: {
    role: "warehouse_supervisor",
    label: "Warehouse Supervisor",
    defaultScope: "department",
    permissions: [
      P.EMPLOYEES_READ,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.LEAVE_APPROVE,
      P.WORKFORCE_ERP_READ,
      P.WORKFORCE_ERP_WRITE,
      P.OSH_READ,
      P.OSH_WRITE,
      P.BRANDS_READ,
      P.DELEGATIONS_MANAGE,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: false,
  },
  sales_manager: {
    role: "sales_manager",
    label: "Sales Manager",
    defaultScope: "reporting_tree",
    permissions: [
      P.EMPLOYEES_READ,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.LEAVE_APPROVE,
      P.WORKFORCE_ERP_READ,
      P.WORKFORCE_ERP_WRITE,
      P.BRANDS_READ,
      P.DELEGATIONS_MANAGE,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: false,
  },
  recruiter: {
    role: "recruiter",
    label: "Talent Acquisition Specialist",
    defaultScope: "legal_entity",
    permissions: [
      P.EMPLOYEES_READ,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.BRANDS_READ,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: false,
  },
  hr_officer: {
    role: "hr_officer",
    label: "HR Officer",
    defaultScope: "legal_entity",
    permissions: [
      P.EMPLOYEES_READ,
      P.EMPLOYEES_WRITE,
      P.EMPLOYEES_READ_SENSITIVE,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.LEAVE_APPROVE,
      P.HR_CASES_READ_OWN,
      P.HR_CASES_CREATE,
      P.WORKFORCE_ERP_READ,
      P.OSH_READ,
      P.OSH_WRITE,
      P.BRANDS_READ,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: true,
  },
  hr_manager: {
    role: "hr_manager",
    label: "HR Manager",
    defaultScope: "legal_entity",
    permissions: [
      P.EMPLOYEES_READ,
      P.EMPLOYEES_WRITE,
      P.EMPLOYEES_READ_SENSITIVE,
      P.EMPLOYEES_EXPORT,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.LEAVE_APPROVE,
      P.LEAVE_CONFIGURE_CALENDAR,
      P.PAYROLL_READ,
      P.PAYROLL_VERIFY_STATUTORY,
      P.HR_CASES_READ_OWN,
      P.HR_CASES_CREATE,
      P.HR_CASES_MANAGE,
      P.WORKFORCE_ERP_READ,
      P.WORKFORCE_ERP_WRITE,
      P.OSH_READ,
      P.OSH_WRITE,
      P.BRANDS_READ,
      P.BRANDS_WRITE,
      P.DELEGATIONS_MANAGE,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: true,
  },
  hr_admin: {
    role: "hr_admin",
    label: "HR Administrator",
    defaultScope: "all",
    permissions: [
      P.EMPLOYEES_READ,
      P.EMPLOYEES_WRITE,
      P.EMPLOYEES_READ_SENSITIVE,
      P.EMPLOYEES_EXPORT,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.LEAVE_APPROVE,
      P.LEAVE_CONFIGURE_CALENDAR,
      P.PAYROLL_READ,
      P.PAYROLL_RUN,
      P.PAYROLL_VERIFY_STATUTORY,
      P.PAYROLL_CONFIGURE_STATUTORY,
      P.PAYROLL_EXPORT_RETURNS,
      P.HR_CASES_READ_OWN,
      P.HR_CASES_CREATE,
      P.HR_CASES_MANAGE,
      P.WORKFORCE_ERP_READ,
      P.WORKFORCE_ERP_WRITE,
      P.OSH_READ,
      P.OSH_WRITE,
      P.BRANDS_READ,
      P.BRANDS_WRITE,
      P.AUDIT_READ,
      P.AUDIT_VERIFY,
      P.SETTINGS_MANAGE,
      P.DELEGATIONS_MANAGE,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: true,
  },
  hr_director: {
    role: "hr_director",
    label: "HR Director",
    defaultScope: "all",
    permissions: [
      P.EMPLOYEES_READ,
      P.EMPLOYEES_WRITE,
      P.EMPLOYEES_READ_SENSITIVE,
      P.EMPLOYEES_EXPORT,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.LEAVE_APPROVE,
      P.LEAVE_CONFIGURE_CALENDAR,
      P.PAYROLL_READ,
      P.PAYROLL_APPROVE,
      P.PAYROLL_VERIFY_STATUTORY,
      P.PAYROLL_EXPORT_RETURNS,
      P.HR_CASES_READ_OWN,
      P.HR_CASES_CREATE,
      P.HR_CASES_MANAGE,
      P.WORKFORCE_ERP_READ,
      P.WORKFORCE_ERP_WRITE,
      P.OSH_READ,
      P.OSH_WRITE,
      P.BRANDS_READ,
      P.BRANDS_WRITE,
      P.AUDIT_READ,
      P.AUDIT_VERIFY,
      P.SETTINGS_MANAGE,
      P.DELEGATIONS_MANAGE,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: true,
  },
  payroll_officer: {
    role: "payroll_officer",
    label: "Payroll Officer",
    defaultScope: "legal_entity",
    permissions: [
      P.EMPLOYEES_READ,
      P.EMPLOYEES_READ_SENSITIVE,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.PAYROLL_READ,
      P.PAYROLL_RUN,
      P.PAYROLL_CONFIGURE_STATUTORY,
      P.PAYROLL_EXPORT_RETURNS,
      P.BRANDS_READ,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: true,
  },
  finance_manager: {
    role: "finance_manager",
    label: "Finance Manager",
    defaultScope: "all",
    permissions: [
      P.EMPLOYEES_READ,
      P.EMPLOYEES_READ_SENSITIVE,
      P.LEAVE_READ,
      P.LEAVE_REQUEST,
      P.PAYROLL_READ,
      P.PAYROLL_APPROVE,
      P.PAYROLL_DISBURSE,
      P.PAYROLL_VERIFY_STATUTORY,
      P.PAYROLL_EXPORT_RETURNS,
      P.WORKFORCE_ERP_READ,
      P.BRANDS_READ,
      P.BRANDS_WRITE,
      P.DELEGATIONS_MANAGE,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: true,
  },
  read_only_executive: {
    role: "read_only_executive",
    label: "Executive Observer (Read-Only)",
    defaultScope: "all",
    permissions: [
      P.EMPLOYEES_READ,
      P.LEAVE_READ,
      P.PAYROLL_READ,
      P.WORKFORCE_ERP_READ,
      P.OSH_READ,
      P.BRANDS_READ,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: false,
  },
  auditor: {
    role: "auditor",
    label: "Compliance & Statutory Auditor",
    defaultScope: "all",
    permissions: [
      P.EMPLOYEES_READ,
      P.LEAVE_READ,
      P.PAYROLL_READ,
      P.PAYROLL_EXPORT_RETURNS,
      P.OSH_READ,
      P.BRANDS_READ,
      P.AUDIT_READ,
      P.AUDIT_VERIFY,
      P.METRICS_READ,
    ],
    canHoldSensitiveData: false,
  },
  system_admin: {
    role: "system_admin",
    label: "System Administrator",
    defaultScope: "all",
    permissions: Object.values(PERMISSIONS),
    canHoldSensitiveData: true,
  },
};

export interface SodConflictRule {
  id: string;
  name: string;
  severity: "high" | "medium";
  conflictingPermissions: [PermissionKey, PermissionKey];
  rationale: string;
  kenyaControlRef: string;
}

export const SOD_CONFLICT_RULES: readonly SodConflictRule[] = [
  {
    id: "SOD-PAY-01",
    name: "Payroll Run Creation vs Payroll Approval",
    severity: "high",
    conflictingPermissions: [P.PAYROLL_RUN, P.PAYROLL_APPROVE],
    rationale: "Same principal should not prepare payroll totals and authorize disbursement signoff without a second checker.",
    kenyaControlRef: "Dual Maker-Checker Control",
  },
  {
    id: "SOD-PAY-02",
    name: "Statutory Rule Authoring vs Verification",
    severity: "high",
    conflictingPermissions: [P.PAYROLL_CONFIGURE_STATUTORY, P.PAYROLL_VERIFY_STATUTORY],
    rationale: "Author of KRA/NSSF/SHA/AHL rate table changes should not self-verify legal schedule correctness.",
    kenyaControlRef: "Finance & Statutory Governance",
  },
  {
    id: "SOD-HR-01",
    name: "Employee Master Write vs Payroll Disbursement",
    severity: "high",
    conflictingPermissions: [P.EMPLOYEES_WRITE, P.PAYROLL_DISBURSE],
    rationale: "Ability to create/alter employees/bank details combined with releasing M-Pesa/bank funds creates ghost-worker risk.",
    kenyaControlRef: "Anti-Ghost-Worker Segregation",
  },
  {
    id: "SOD-AUD-01",
    name: "Operational Mutation vs Audit Settings",
    severity: "medium",
    conflictingPermissions: [P.SETTINGS_MANAGE, P.AUDIT_READ],
    rationale: "Administrators with configuration control should have audit trails independently reviewed by an Auditor role.",
    kenyaControlRef: "ODPC / ISO 27001 Log Independence",
  },
];

export interface SodConflictFinding {
  ruleId: string;
  name: string;
  severity: "high" | "medium";
  conflictingPermissions: [PermissionKey, PermissionKey];
  rationale: string;
  mitigation: string;
}

export function getRoleGrantProfile(role: string): RoleGrantProfile | null {
  if (role in ROLE_PERMISSION_MAP) {
    return ROLE_PERMISSION_MAP[role as PeopleOsRoleKey];
  }
  return null;
}

export function getRolePermissions(role: string): PermissionKey[] {
  const profile = getRoleGrantProfile(role);
  return profile ? [...profile.permissions] : [];
}

export function getRoleScope(role: string): ScopeType {
  return getRoleGrantProfile(role)?.defaultScope ?? "self";
}

export function hasPermission(role: string, permission: PermissionKey): boolean {
  const perms = getRolePermissions(role);
  return perms.includes(permission);
}

export function hasAnyPermission(role: string, permissions: readonly PermissionKey[]): boolean {
  const perms = new Set(getRolePermissions(role));
  return permissions.some((p) => perms.has(p));
}

export function detectSodConflicts(permissions: readonly PermissionKey[]): SodConflictFinding[] {
  const granted = new Set(permissions);
  const findings: SodConflictFinding[] = [];
  for (const rule of SOD_CONFLICT_RULES) {
    const [a, b] = rule.conflictingPermissions;
    if (granted.has(a) && granted.has(b)) {
      findings.push({
        ruleId: rule.id,
        name: rule.name,
        severity: rule.severity,
        conflictingPermissions: [a, b],
        rationale: rule.rationale,
        mitigation: `Enforced at runtime via separate Maker-Checker actor checks (${rule.kenyaControlRef}).`,
      });
    }
  }
  return findings;
}

export interface RoutePermissionEntry {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  requiredPermission: PermissionKey;
  scope: ScopeType;
}

export const ROUTE_PERMISSION_MANIFEST: readonly RoutePermissionEntry[] = [
  { method: "GET", path: "/api/employees", requiredPermission: P.EMPLOYEES_READ, scope: "reporting_tree" },
  { method: "POST", path: "/api/employees", requiredPermission: P.EMPLOYEES_WRITE, scope: "legal_entity" },
  { method: "GET", path: "/api/leave-requests", requiredPermission: P.LEAVE_READ, scope: "reporting_tree" },
  { method: "POST", path: "/api/leave-requests", requiredPermission: P.LEAVE_REQUEST, scope: "self" },
  { method: "POST", path: "/api/leave/requests/preview", requiredPermission: P.LEAVE_REQUEST, scope: "self" },
  { method: "GET", path: "/api/leave/holidays", requiredPermission: P.LEAVE_READ, scope: "legal_entity" },
  { method: "POST", path: "/api/leave/holidays", requiredPermission: P.LEAVE_CONFIGURE_CALENDAR, scope: "legal_entity" },
  { method: "POST", path: "/api/leave-requests/:requestId/decision", requiredPermission: P.LEAVE_APPROVE, scope: "reporting_tree" },
  { method: "GET", path: "/api/payroll/runs", requiredPermission: P.PAYROLL_READ, scope: "all" },
  { method: "POST", path: "/api/payroll/runs", requiredPermission: P.PAYROLL_RUN, scope: "all" },
  { method: "POST", path: "/api/payroll/approve", requiredPermission: P.PAYROLL_APPROVE, scope: "all" },
  { method: "POST", path: "/api/payroll/runs/:runId/disburse-mpesa", requiredPermission: P.PAYROLL_DISBURSE, scope: "all" },
  { method: "POST", path: "/api/payroll/statutory-configs/:configId/verify", requiredPermission: P.PAYROLL_VERIFY_STATUTORY, scope: "all" },
  { method: "GET", path: "/api/payroll/runs/:runId/integrity-check", requiredPermission: P.PAYROLL_READ, scope: "all" },
  { method: "GET", path: "/api/payroll/runs/:runId/returns/:type", requiredPermission: P.PAYROLL_EXPORT_RETURNS, scope: "all" },
  { method: "GET", path: "/api/hr-cases", requiredPermission: P.HR_CASES_READ_OWN, scope: "self" },
  { method: "POST", path: "/api/hr-cases", requiredPermission: P.HR_CASES_CREATE, scope: "self" },
  { method: "PATCH", path: "/api/hr-cases/:id", requiredPermission: P.HR_CASES_MANAGE, scope: "all" },
  { method: "GET", path: "/api/workforce-erp/brands", requiredPermission: P.BRANDS_READ, scope: "all" },
  { method: "POST", path: "/api/workforce-erp/brands", requiredPermission: P.BRANDS_WRITE, scope: "all" },
  { method: "GET", path: "/api/workforce-erp/osh", requiredPermission: P.OSH_READ, scope: "department" },
  { method: "PATCH", path: "/api/workforce-erp/osh/:id", requiredPermission: P.OSH_WRITE, scope: "department" },
  { method: "GET", path: "/api/audit-events", requiredPermission: P.AUDIT_READ, scope: "all" },
  { method: "GET", path: "/api/admin/audit/verify", requiredPermission: P.AUDIT_VERIFY, scope: "all" },
  { method: "GET", path: "/api/admin/access-report", requiredPermission: P.AUDIT_READ, scope: "all" },
  { method: "GET", path: "/api/metrics/catalog", requiredPermission: P.METRICS_READ, scope: "all" },
  { method: "POST", path: "/api/reports/export-readiness", requiredPermission: P.METRICS_READ, scope: "all" },
  { method: "POST", path: "/api/reports/export-audit", requiredPermission: P.METRICS_READ, scope: "all" },
];
