import tradeSnapshot from './trade-snapshot.json';
// Fallback store providing immediate enterprise resilience
// for Rekker PeopleOS when remote PostgreSQL/Express is unavailable (e.g. offline dev, Vercel static deployments)

const FB_NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;
function fbDate(deltaDays: number): string {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60_000;
  const d = new Date(utc + FB_NAIROBI_OFFSET_MS);
  d.setDate(d.getDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}
function fbDateTime(deltaDays: number, timeUtc = '09:00:00'): string {
  return `${fbDate(deltaDays)}T${timeUtc}Z`;
}
function fbYearMonth(deltaMonths: number): string {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60_000;
  const d = new Date(utc + FB_NAIROBI_OFFSET_MS);
  d.setDate(1);
  d.setMonth(d.getMonth() + deltaMonths);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
const FB_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;
function fbMonthLabel(deltaMonths: number): string {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60_000;
  const d = new Date(utc + FB_NAIROBI_OFFSET_MS);
  d.setDate(1);
  d.setMonth(d.getMonth() + deltaMonths);
  return `${FB_MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}
function fbYtdMonthNames(): string[] {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60_000;
  const d = new Date(utc + FB_NAIROBI_OFFSET_MS);
  return FB_MONTH_NAMES.slice(0, d.getMonth() + 1);
}
function fbShortMonth(deltaMonths: number): string {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60_000;
  const d = new Date(utc + FB_NAIROBI_OFFSET_MS);
  d.setDate(1);
  d.setMonth(d.getMonth() + deltaMonths);
  return FB_MONTH_NAMES[d.getMonth()]!.slice(0, 3);
}
function fbBusinessDays(start: string, end: string): number {
  const cur = new Date(`${start}T00:00:00Z`);
  const fin = new Date(`${end}T00:00:00Z`);
  let days = 0;
  while (cur <= fin) {
    const w = cur.getUTCDay();
    if (w !== 0 && w !== 6) days += 1;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return Math.max(1, days);
}

export interface MockDepartment {
  id: string;
  name: string;
  code: string;
  managerEmployeeId?: string | null;
  managerName?: string | null;
  location: string;
  headcount: number;
  budgetedPositions: number;
  description?: string;
}

export interface MockEmployee {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  preferredName?: string | null;
  workEmail: string;
  phone?: string | null;
  jobTitle: string;
  departmentId: string;
  departmentName: string;
  managerId?: string | null;
  managerName?: string | null;
  location: string;
  employmentType: 'permanent' | 'contract' | 'probation' | 'casual';
  status: 'active' | 'on_leave' | 'probation' | 'terminated';
  startDate: string;
  probationEndDate?: string | null;
  contractEndDate?: string | null;
  isDemo: boolean;
}

export interface MockLeaveRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  approverId?: string | null;
  decisionComment?: string | null;
  submittedAt: string;
  decidedAt?: string | null;
  isDemo: boolean;
}

const DEFAULT_DEPTS: MockDepartment[] = [
  { id: '20000000-0000-4000-8000-000000000001', code: 'MFG', name: 'Formulation & Filling', description: 'Home & personal care formulation, filling lines, batch quality inspection.', location: 'Nairobi Production Facility', managerEmployeeId: '10000000-0000-4000-8000-000000000001', managerName: 'Achieng Odhiambo', headcount: 3, budgetedPositions: 15 },
  { id: '20000000-0000-4000-8000-000000000002', code: 'DIST', name: 'Logistics & Distribution', description: 'Fleet transport, distribution hub management, route dispatching.', location: 'Nairobi Central Logistics Hub', managerEmployeeId: '10000000-0000-4000-8000-000000000003', managerName: 'Juma Omondi', headcount: 2, budgetedPositions: 12 },
  { id: '20000000-0000-4000-8000-000000000003', code: 'BRAND', name: 'Brand & Commercial Marketing', description: 'Brand activation, trade marketing, distributor relations.', location: 'Westlands Commercial Office', managerEmployeeId: '10000000-0000-4000-8000-000000000005', managerName: 'Brenda Mutheu', headcount: 2, budgetedPositions: 8 },
  { id: '20000000-0000-4000-8000-000000000004', code: 'PEOPLE', name: 'People Operations & Culture', description: 'Workforce intelligence, statutory compliance, talent acquisition.', location: 'Westlands Commercial Office', managerEmployeeId: '10000000-0000-4000-8000-000000000007', managerName: 'David Kibet', headcount: 2, budgetedPositions: 6 },
  { id: '20000000-0000-4000-8000-000000000005', code: 'FIN', name: 'Finance & Supply Chain', description: 'Financial accounting, KRA reporting, payroll governance.', location: 'Westlands Commercial Office', managerEmployeeId: null, managerName: null, headcount: 1, budgetedPositions: 5 },
];

const DEFAULT_EMPS: MockEmployee[] = [
  { id: '10000000-0000-4000-8000-000000000001', employeeNumber: 'REK-0101', firstName: 'Achieng', lastName: 'Odhiambo', preferredName: 'Achieng', workEmail: 'achieng.odhiambo@rekker-demo.invalid', phone: null, jobTitle: 'Plant Operations Director', departmentId: '20000000-0000-4000-8000-000000000001', departmentName: 'Formulation & Filling', managerId: null, managerName: null, location: 'Nairobi Production Facility', employmentType: 'permanent', status: 'active', startDate: '2021-03-15', probationEndDate: null, contractEndDate: null, isDemo: true },
  { id: '10000000-0000-4000-8000-000000000002', employeeNumber: 'REK-0102', firstName: 'Mwangi', lastName: 'Kariuki', preferredName: 'Mwangi', workEmail: 'mwangi.kariuki@rekker-demo.invalid', phone: null, jobTitle: 'Lead Formulation & Quality Chemist', departmentId: '20000000-0000-4000-8000-000000000001', departmentName: 'Formulation & Filling', managerId: '10000000-0000-4000-8000-000000000001', managerName: 'Achieng Odhiambo', location: 'Nairobi Production Facility', employmentType: 'permanent', status: 'active', startDate: '2022-06-01', probationEndDate: null, contractEndDate: null, isDemo: true },
  { id: '10000000-0000-4000-8000-000000000003', employeeNumber: 'REK-0103', firstName: 'Juma', lastName: 'Omondi', preferredName: null, workEmail: 'juma.omondi@rekker-demo.invalid', phone: null, jobTitle: 'Logistics Fleet Manager', departmentId: '20000000-0000-4000-8000-000000000002', departmentName: 'Logistics & Distribution', managerId: null, managerName: null, location: 'Nairobi Central Logistics Hub', employmentType: 'permanent', status: 'active', startDate: '2022-09-10', probationEndDate: null, contractEndDate: null, isDemo: true },
  { id: '10000000-0000-4000-8000-000000000004', employeeNumber: 'REK-0104', firstName: 'Wanjiku', lastName: 'Kimani', preferredName: 'Wawa', workEmail: 'wanjiku.kimani@rekker-demo.invalid', phone: null, jobTitle: 'Distribution Dispatch Specialist', departmentId: '20000000-0000-4000-8000-000000000002', departmentName: 'Logistics & Distribution', managerId: '10000000-0000-4000-8000-000000000003', managerName: 'Juma Omondi', location: 'Nairobi Central Logistics Hub', employmentType: 'permanent', status: 'on_leave', startDate: '2023-04-12', probationEndDate: null, contractEndDate: null, isDemo: true },
  { id: '10000000-0000-4000-8000-000000000005', employeeNumber: 'REK-0105', firstName: 'Brenda', lastName: 'Mutheu', preferredName: 'Brenda', workEmail: 'brenda.mutheu@rekker-demo.invalid', phone: null, jobTitle: 'Brand Strategy & Trade Lead', departmentId: '20000000-0000-4000-8000-000000000003', departmentName: 'Brand & Commercial Marketing', managerId: null, managerName: null, location: 'Westlands Commercial Office', employmentType: 'permanent', status: 'active', startDate: '2022-01-10', probationEndDate: null, contractEndDate: null, isDemo: true },
  { id: '10000000-0000-4000-8000-000000000006', employeeNumber: 'REK-0106', firstName: 'Brian', lastName: 'Kiprotich', preferredName: 'Brian', workEmail: 'brian.kiprotich@rekker-demo.invalid', phone: null, jobTitle: 'Digital Growth & Social Media Specialist', departmentId: '20000000-0000-4000-8000-000000000003', departmentName: 'Brand & Commercial Marketing', managerId: '10000000-0000-4000-8000-000000000005', managerName: 'Brenda Mutheu', location: 'Westlands Commercial Office', employmentType: 'contract', status: 'active', startDate: '2024-02-01', probationEndDate: null, contractEndDate: '2026-04-30', isDemo: true },
  { id: '10000000-0000-4000-8000-000000000007', employeeNumber: 'REK-0107', firstName: 'David', lastName: 'Kibet', preferredName: 'David', workEmail: 'david.kibet@rekker-demo.invalid', phone: null, jobTitle: 'Head of People & Organization Culture', departmentId: '20000000-0000-4000-8000-000000000004', departmentName: 'People Operations & Culture', managerId: null, managerName: null, location: 'Westlands Commercial Office', employmentType: 'permanent', status: 'active', startDate: '2021-08-01', probationEndDate: null, contractEndDate: null, isDemo: true },
  { id: '10000000-0000-4000-8000-000000000008', employeeNumber: 'REK-0108', firstName: 'Faith', lastName: 'Chebet', preferredName: 'Faith', workEmail: 'faith.chebet@rekker-demo.invalid', phone: null, jobTitle: 'Talent Acquisition & Employee Experience Officer', departmentId: '20000000-0000-4000-8000-000000000004', departmentName: 'People Operations & Culture', managerId: '10000000-0000-4000-8000-000000000007', managerName: 'David Kibet', location: 'Westlands Commercial Office', employmentType: 'probation', status: 'probation', startDate: '2026-01-15', probationEndDate: '2026-04-15', contractEndDate: null, isDemo: true },
  { id: '10000000-0000-4000-8000-000000000009', employeeNumber: 'REK-0109', firstName: 'Dennis', lastName: 'Otieno', preferredName: 'Denno', workEmail: 'dennis.otieno@rekker-demo.invalid', phone: null, jobTitle: 'Financial Accountant & Payroll Controller', departmentId: '20000000-0000-4000-8000-000000000005', departmentName: 'Finance & Supply Chain', managerId: null, managerName: null, location: 'Westlands Commercial Office', employmentType: 'permanent', status: 'active', startDate: '2023-01-09', probationEndDate: null, contractEndDate: null, isDemo: true },
  { id: '10000000-0000-4000-8000-000000000010', employeeNumber: 'REK-0110', firstName: 'Sarah', lastName: 'Njeri', preferredName: 'Sarah', workEmail: 'sarah.njeri@rekker-demo.invalid', phone: null, jobTitle: 'Junior Quality Assurance Chemist', departmentId: '20000000-0000-4000-8000-000000000001', departmentName: 'Formulation & Filling', managerId: '10000000-0000-4000-8000-000000000002', managerName: 'Mwangi Kariuki', location: 'Nairobi Production Facility', employmentType: 'permanent', status: 'active', startDate: '2024-05-02', probationEndDate: null, contractEndDate: null, isDemo: true },
];

const DEFAULT_LEAVES: MockLeaveRequest[] = [
  { id: 'leave-001', employeeId: '10000000-0000-4000-8000-000000000004', employeeName: 'Wanjiku Kimani', leaveType: 'annual', startDate: fbDate(-45), endDate: fbDate(-33), days: 10, reason: 'Annual rest and family leave', status: 'approved', approverId: '10000000-0000-4000-8000-000000000007', decisionComment: 'Approved. Fleet coverage confirmed.', submittedAt: fbDateTime(-60, '08:30:00'), decidedAt: fbDateTime(-59, '10:00:00'), isDemo: true },
  { id: 'leave-002', employeeId: '10000000-0000-4000-8000-000000000006', employeeName: 'Brian Kiprotich', leaveType: 'annual', startDate: fbDate(5), endDate: fbDate(12), days: 6, reason: 'Professional certification exam study period', status: 'pending', approverId: null, decisionComment: null, submittedAt: fbDateTime(-3, '11:45:00'), decidedAt: null, isDemo: true },
  { id: 'leave-003', employeeId: '10000000-0000-4000-8000-000000000002', employeeName: 'Mwangi Kariuki', leaveType: 'paternity', startDate: fbDate(14), endDate: fbDate(27), days: 14, reason: 'Paternity leave under Employment Act 2007 s.29(8) — 2 weeks full pay', status: 'pending', approverId: null, decisionComment: null, submittedAt: fbDateTime(-2, '09:15:00'), decidedAt: null, isDemo: true },
];

const DEFAULT_AUDITS = [
  { id: 'audit-001', occurredAt: fbDateTime(-5, '14:20:00'), actor: 'David Kibet (HR Admin)', action: 'LEAVE_APPROVE', targetType: 'leave_request', targetId: 'leave-001', summary: 'Approved annual leave for Wanjiku Kimani', isDemo: true },
  { id: 'audit-002', occurredAt: fbDateTime(-10, '09:00:00'), actor: 'Dennis Otieno (Finance)', action: 'PAYROLL_GENERATION', targetType: 'payroll_period', targetId: `period-${fbYearMonth(-1)}`, summary: `Finalized statutory KRA & NSSF payroll report for ${fbYearMonth(-1)}`, isDemo: true },
  { id: 'audit-003', occurredAt: fbDateTime(-14, '16:45:00'), actor: 'Faith Chebet (Recruiter)', action: 'CANDIDATE_SCREEN', targetType: 'candidate', targetId: 'cand-001', summary: 'Completed phone interview scorecard for Formulation & Filling Engineer candidate', isDemo: true },
];

// Kenya statutory defaults (Employment Act 2007; NEEDS_LEGAL_REVIEW)
const DEFAULT_LEAVE_POLICIES: Array<{
  id: string;
  code: string;
  name: string;
  entitlementDays: number;
  accrualMethod: 'annual' | 'monthly';
  active: boolean;
}> = [
  { id: 'policy-annual', code: 'annual', name: 'Annual Leave', entitlementDays: 21, accrualMethod: 'monthly', active: true },
  { id: 'policy-sick', code: 'sick', name: 'Sick Leave', entitlementDays: 14, accrualMethod: 'annual', active: true },
  { id: 'policy-maternity', code: 'maternity', name: 'Maternity Leave', entitlementDays: 90, accrualMethod: 'annual', active: true },
  { id: 'policy-paternity', code: 'paternity', name: 'Paternity Leave', entitlementDays: 14, accrualMethod: 'annual', active: true },
  { id: 'policy-compassionate', code: 'compassionate', name: 'Compassionate Leave', entitlementDays: 3, accrualMethod: 'annual', active: true },
  { id: 'policy-unpaid', code: 'unpaid', name: 'Unpaid Leave', entitlementDays: 30, accrualMethod: 'annual', active: true },
];

const FALLBACK_KENYA_HOLIDAYS: Array<{ date: string; name: string; sourceNote?: string }> = [
  { date: '2026-01-01', name: "New Year's Day", sourceNote: 'Kenya Public Holidays Act Cap 110' },
  { date: '2026-05-01', name: 'Labour Day', sourceNote: 'Kenya Public Holidays Act Cap 110' },
  { date: '2026-06-01', name: 'Madaraka Day', sourceNote: 'Kenya Public Holidays Act Cap 110' },
  { date: '2026-10-10', name: 'Mazingira Day', sourceNote: 'Kenya Public Holidays Act Cap 110' },
  { date: '2026-10-20', name: 'Mashujaa Day', sourceNote: 'Kenya Public Holidays Act Cap 110' },
  { date: '2026-12-12', name: 'Jamhuri Day', sourceNote: 'Kenya Public Holidays Act Cap 110' },
  { date: '2026-12-25', name: 'Christmas Day', sourceNote: 'Kenya Public Holidays Act Cap 110' },
  { date: '2026-12-26', name: 'Utamaduni / Boxing Day', sourceNote: 'Kenya Public Holidays Act Cap 110' },
];

const DEFAULT_EXPENSES: Array<{
  id: string;
  employeeId: string;
  employeeName: string;
  title: string;
  category: string;
  amountKes: number;
  incurredDate: string;
  receiptReference: string | null;
  notes: string;
  status: string;
  approverUserId: string | null;
  decisionComment: string | null;
  decidedAt: string | null;
  createdAt: string;
}> = [
  { id: 'exp-001', employeeId: '10000000-0000-4000-8000-000000000003', employeeName: 'Juma Omondi', title: 'Nakuru Cold-Chain Distributor Audit Travel & Fuel', category: 'Travel & Fleet', amountKes: 14800, incurredDate: fbDate(-3), receiptReference: 'KRA-ETR-991827', notes: 'Overnight route audit across Nakuru & Naivasha hubs.', status: 'pending', approverUserId: null, decisionComment: null, decidedAt: null, createdAt: fbDateTime(-3, '15:10:00') },
  { id: 'exp-002', employeeId: '10000000-0000-4000-8000-000000000005', employeeName: 'Brenda Mutheu', title: 'Trade Activation POS Display Print Materials', category: 'Commercial Marketing', amountKes: 28500, incurredDate: fbDate(-12), receiptReference: 'INV-2026-441', notes: 'Westlands launch kits.', status: 'approved', approverUserId: 'user_demo_admin_01', decisionComment: 'Approved within budget.', decidedAt: fbDateTime(-11, '10:20:00'), createdAt: fbDateTime(-12, '11:00:00') },
];

const DEFAULT_ASSETS: Array<{
  id: string;
  assetTag: string;
  name: string;
  category: string;
  serialNumber: string;
  condition: string;
  assignedEmployeeId: string | null;
  assignedEmployeeName: string | null;
  assignedDate: string | null;
  returnDueDate: string | null;
  status: string;
  valueKes: number;
}> = [
  { id: 'asset-001', assetTag: 'REK-IT-041', name: 'ThinkPad X1 Carbon Gen 12', category: 'Laptop & Workstation', serialNumber: 'PF49KL21', condition: 'good', assignedEmployeeId: '10000000-0000-4000-8000-000000000007', assignedEmployeeName: 'David Kibet', assignedDate: '2024-06-15', returnDueDate: null, status: 'assigned', valueKes: 195000 },
  { id: 'asset-002', assetTag: 'REK-IT-058', name: 'MacBook Pro 14 M3', category: 'Laptop & Workstation', serialNumber: 'C02YW9Q8', condition: 'good', assignedEmployeeId: '10000000-0000-4000-8000-000000000006', assignedEmployeeName: 'Brian Kiprotich', assignedDate: '2024-02-01', returnDueDate: '2026-04-30', status: 'assigned', valueKes: 240000 },
  { id: 'asset-003', assetTag: 'REK-FLT-012', name: 'Isuzu FRR Refrigerated Distribution Truck', category: 'Fleet Vehicle', serialNumber: 'KDM-482L', condition: 'good', assignedEmployeeId: '10000000-0000-4000-8000-000000000003', assignedEmployeeName: 'Juma Omondi', assignedDate: '2023-03-10', returnDueDate: null, status: 'assigned', valueKes: 5400000 },
  { id: 'asset-004', assetTag: 'REK-PPE-089', name: 'Industrial Formulation Thermal Safety Kit', category: 'Safety PPE', serialNumber: 'PPE-2026-89', condition: 'new', assignedEmployeeId: null, assignedEmployeeName: null, assignedDate: null, returnDueDate: null, status: 'available', valueKes: 18500 },
];

const DEFAULT_ONBOARDING_TASKS: Array<{
  id: string;
  employeeId: string;
  employeeName: string;
  workflowType: 'onboarding' | 'offboarding';
  title: string;
  category: string;
  dueDate: string;
  completed: boolean;
}> = [
  { id: 'task-01', employeeId: '10000000-0000-4000-8000-000000000008', employeeName: 'Faith Chebet', workflowType: 'onboarding', title: 'Collect & Verify KRA PIN, NSSF & SHIF Numbers', category: 'Compliance', dueDate: '2026-01-20', completed: true },
  { id: 'task-02', employeeId: '10000000-0000-4000-8000-000000000008', employeeName: 'Faith Chebet', workflowType: 'onboarding', title: 'Sign Employment Act §10 Contract & ODPC Privacy Notice', category: 'Compliance', dueDate: '2026-01-22', completed: true },
  { id: 'task-03', employeeId: '10000000-0000-4000-8000-000000000008', employeeName: 'Faith Chebet', workflowType: 'onboarding', title: 'Provision Corporate Laptop, Email & ERP Access', category: 'IT & Assets', dueDate: '2026-01-25', completed: true },
  { id: 'task-06', employeeId: '10000000-0000-4000-8000-000000000008', employeeName: 'Faith Chebet', workflowType: 'onboarding', title: 'Final 90-Day Probation Assessment & Confirmation Signoff', category: 'HR & Benefits', dueDate: fbDate(20), completed: false },
  { id: 'task-07', employeeId: '10000000-0000-4000-8000-000000000006', employeeName: 'Brian Kiprotich', workflowType: 'offboarding', title: 'Fixed-Term Contract Renewal or Exit Decision Review', category: 'Compliance', dueDate: fbDate(20), completed: false },
  { id: 'task-08', employeeId: '10000000-0000-4000-8000-000000000006', employeeName: 'Brian Kiprotich', workflowType: 'offboarding', title: 'Asset Clearance: Recover MacBook Pro (REK-IT-058)', category: 'IT & Assets', dueDate: fbDate(35), completed: false },
];

const DEFAULT_STATUTORY_CONFIGS = [
  {
    id: 'stat-ke-2026-phase4-rekker-demo',
    name: 'Kenya Statutory Schedule 2026 (NSSF Year 4 + Tax-Allowable SHIF/AHL · NEEDS_LEGAL_REVIEW)',
    effectiveFrom: '2026-02-01',
    isActive: true,
    nssf: { rate: 0.06, tier1UpperLimitKes: 9000, tier2UpperLimitKes: 108000, employerMatch: true },
    shif: { rate: 0.0275, minimumKes: 300, deductibleFromTaxablePay: true, insuranceReliefRate: 0, insuranceReliefMaxKes: 0 },
    housingLevy: { employeeRate: 0.015, employerRate: 0.015, deductibleFromTaxablePay: true },
    paye: {
      personalReliefKes: 2400,
      bands: [
        { label: 'First KES 24,000', limitKes: 24000, rate: 0.1 },
        { label: 'Next KES 8,333', limitKes: 8333, rate: 0.25 },
        { label: 'Next KES 467,667', limitKes: 467667, rate: 0.3 },
        { label: 'Next KES 300,000', limitKes: 300000, rate: 0.325 },
        { label: 'Above KES 800,000', limitKes: null, rate: 0.35 },
      ],
    },
  },
  {
    id: 'stat-ke-2025-02-rekker-demo',
    name: 'Kenya Statutory Schedule 2025/2026 (NSSF Phase 3 + SHIF + AHL)',
    effectiveFrom: '2025-02-01',
    isActive: false,
    nssf: { rate: 0.06, tier1UpperLimitKes: 8000, tier2UpperLimitKes: 72000, employerMatch: true },
    shif: { rate: 0.0275, minimumKes: 300, deductibleFromTaxablePay: false, insuranceReliefRate: 0.15, insuranceReliefMaxKes: 5000 },
    housingLevy: { employeeRate: 0.015, employerRate: 0.015, deductibleFromTaxablePay: false },
    paye: {
      personalReliefKes: 2400,
      bands: [
        { label: 'First KES 24,000', limitKes: 24000, rate: 0.1 },
        { label: 'Next KES 8,333', limitKes: 8333, rate: 0.25 },
        { label: 'Next KES 467,667', limitKes: 467667, rate: 0.3 },
        { label: 'Next KES 300,000', limitKes: 300000, rate: 0.325 },
        { label: 'Above KES 800,000', limitKes: null, rate: 0.35 },
      ],
    },
  },
];

const FALLBACK_HR_CASES: Array<any> = [
  { id: 'hrc-001', caseNumber: 'HRC-DEMO-001', category: 'workplace_query', severity: 'low', title: 'Fixed-Term Contract Renewal Clarification', description: `Review timeline and statutory gratuity query ahead of ${fbDate(35)} contract end.`, confidentialNotes: 'HR Director noted positive KPI attainment; renewal addendum drafted.', status: 'investigating', resolutionSummary: null, createdAt: fbDateTime(-10, '09:30:00') },
];
const FALLBACK_WF_RULES: Array<any> = [
  { id: 'wf-leave-01', domain: 'leave', name: 'Department Manager + HR Signoff', approvalLevels: 2, slaHours: 24, requiredApproverRoles: ['department_manager', 'hr_manager'], isActive: true },
  { id: 'wf-payroll-01', domain: 'payroll', name: 'Dual Maker-Checker Statutory Disbursement', approvalLevels: 2, slaHours: 48, requiredApproverRoles: ['payroll_officer', 'finance_manager'], isActive: true },
];
const FALLBACK_PRODUCTION_LINES: Array<any> = [
  { id: 'line-mfg-01', code: 'LINE-MFG-01', name: 'Automated Formulation & Mixing Bay A', workZone: 'Formulation Line A', operationalStatus: 'active', minStaffing: 4, operatingHours: '24/7 Continuous (3 Shifts)', costCentreCode: 'CC-MFG-01', requiredSkills: ['Chemical Synthesis', 'Formulation', 'Batch Mixing'], requiredCertifications: ['Chemical Safety & Hazardous Materials Protocol', 'GMP Cleanroom Protocol'] },
  { id: 'line-mfg-02', code: 'LINE-MFG-02', name: 'High-Speed Automated Packaging Line B', workZone: 'Automated Filling Line B', operationalStatus: 'active', minStaffing: 6, operatingHours: '06:00 - 22:00 (2 Shifts)', costCentreCode: 'CC-MFG-01', requiredSkills: ['High-Speed Filling', 'Carton Packaging', 'Labeling'], requiredCertifications: ['Equipment Safety Protocol'] },
  { id: 'line-mfg-03', code: 'LINE-MFG-03', name: 'Cleanroom Quality & Analytical Lab', workZone: 'Quality Control Bay C', operationalStatus: 'maintenance', minStaffing: 2, operatingHours: '08:00 - 17:00', costCentreCode: 'CC-MFG-02', requiredSkills: ['Analytical QC', 'Microbiology', 'Assay Testing'], requiredCertifications: ['GMP Cleanroom Protocol'] },
];

const FALLBACK_SHIFT_TEMPLATES: Array<any> = [
  { id: 'tpl-prod-morn', code: 'SH-PROD-MORN', name: 'Morning Shift (06:00 - 14:00)', unitType: 'production', workZone: 'Formulation Line A', startTime: '06:00', endTime: '14:00', durationHours: 8, minStaffing: 4, costCentreCode: 'CC-MFG-01', requiredCompetency: 'Line Formulation & Filling' },
  { id: 'tpl-whs-day', code: 'SH-WHS-DAY', name: 'Warehouse Full Day (08:00 - 17:00)', unitType: 'warehouse', workZone: 'Nairobi Central Distribution Center', startTime: '08:00', endTime: '17:00', durationHours: 9, minStaffing: 5, costCentreCode: 'CC-WHS-01', requiredCompetency: 'High-Bay Reach Truck' },
  { id: 'tpl-dist-corr', code: 'SH-DIST-CORR', name: 'Northern Corridor Freight Dispatch', unitType: 'distribution', workZone: 'Northern Corridor Fleet Depot', startTime: '05:30', endTime: '16:30', durationHours: 11, minStaffing: 3, costCentreCode: 'CC-LOG-01', requiredCompetency: 'BCE Heavy Commercial' },
];

const FALLBACK_CERTIFICATIONS: Array<any> = [
  { id: 'cert-001', employeeId: '10000000-0000-4000-8000-000000000001', employeeName: 'Achieng Odhiambo', category: 'production_safety', competencyType: 'Chemical Safety & Hazardous Materials Protocol', equipmentType: null, issuingOrg: 'OSHA Kenya Directorate', certificateNumber: 'DOSHS-HAZ-2024-882', issueDate: '2024-01-15', expiryDate: '2027-01-15', verificationStatus: 'verified' },
  { id: 'cert-002', employeeId: '10000000-0000-4000-8000-000000000002', employeeName: 'Mwangi Kariuki', category: 'equipment_operation', competencyType: 'Counterbalance Forklift (Class I/IV)', equipmentType: 'Counterbalance Forklift', issuingOrg: 'Toyota Forklift Training Academy', certificateNumber: 'TFT-FL-2023-1049', issueDate: '2023-08-20', expiryDate: '2026-08-20', verificationStatus: 'verified' },
  { id: 'cert-003', employeeId: '10000000-0000-4000-8000-000000000004', employeeName: 'Wanjiku Kimani', category: 'equipment_operation', competencyType: 'High-Bay Reach Truck (Class II)', equipmentType: 'High-Bay Reach Truck', issuingOrg: 'Chartered Logistics Institute', certificateNumber: 'CLI-RT-2023-0941', issueDate: '2023-04-05', expiryDate: '2026-04-05', verificationStatus: 'verified' },
  { id: 'cert-004', employeeId: '10000000-0000-4000-8000-000000000003', employeeName: 'Juma Omondi', category: 'driving_license', competencyType: 'BCE Commercial Heavy Articulated', equipmentType: null, issuingOrg: 'National Transport and Safety Authority (NTSA)', certificateNumber: 'DL-KE-881204', issueDate: fbDate(-1070), expiryDate: fbDate(23), verificationStatus: 'verified' },
  { id: 'cert-005', employeeId: '10000000-0000-4000-8000-000000000010', employeeName: 'Mercy Chepngetich', category: 'production_safety', competencyType: 'GMP Cleanroom Protocol', equipmentType: null, issuingOrg: 'Kenya Bureau of Standards (KEBS)', certificateNumber: 'KEBS-GMP-2024-551', issueDate: '2024-02-10', expiryDate: '2027-02-10', verificationStatus: 'verified' },
];

const FALLBACK_TERRITORIES: Array<any> = [
  { id: 'terr-01', code: 'TERR-NBO-01', name: 'Nairobi Central & Modern Trade Hub', regionalHub: 'Nairobi Metro', monthlyTargetKes: 5000000, assignedRepCount: 3, costCentreCode: 'CC-SLS-01', commissionRatePct: 2.5 },
  { id: 'terr-02', code: 'TERR-RV-02', name: 'Rift Valley Agrochemical & Industrial Zone', regionalHub: 'Nakuru / Eldoret', monthlyTargetKes: 3800000, assignedRepCount: 2, costCentreCode: 'CC-SLS-02', commissionRatePct: 3.0 },
  { id: 'terr-03', code: 'TERR-CST-03', name: 'Coastal Maritime & Maritime Trade Corridor', regionalHub: 'Mombasa Port', monthlyTargetKes: 3200000, assignedRepCount: 2, costCentreCode: 'CC-SLS-03', commissionRatePct: 3.0 },
  { id: 'terr-04', code: 'TERR-MTK-04', name: 'Mt. Kenya & Upper Eastern Agriculture Belt', regionalHub: 'Nyeri / Meru', monthlyTargetKes: 2600000, assignedRepCount: 1, costCentreCode: 'CC-SLS-04', commissionRatePct: 3.5 },
];

const FALLBACK_SHIFT_SWAPS: Array<any> = [
  { id: 'swap-001', requestingEmployeeId: '10000000-0000-4000-8000-000000000002', requestingEmployeeName: 'Mwangi Kariuki', targetEmployeeId: '10000000-0000-4000-8000-000000000010', targetEmployeeName: 'Mercy Chepngetich', currentShiftName: 'Morning (06:00-14:00)', proposedShiftName: 'Afternoon (14:00-22:00)', reason: 'Attending specialized equipment recertification seminar', status: 'pending', supervisorDecisionComment: null, createdAt: new Date().toISOString() },
];

const FALLBACK_INTEGRATIONS: Array<any> = [
  { key: 'safaricom_daraja', name: 'Safaricom Daraja M-Pesa B2C Gateway', category: 'mobile_money', status: 'sandbox_simulation', configured: true, detail: 'M-Pesa B2C sandbox environment operational. Disburses wage & daily meal stipends.', latencyMs: 24, lastCheckedAt: new Date().toISOString(), configurationRequirement: 'Set MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE' },
  { key: 'ntsa_tims', name: 'NTSA Driver License & PSV Verification', category: 'government_transport', status: 'credential_required', configured: false, detail: 'TIMS API endpoint unconfigured. Set NTSA_TIMS_API_KEY for live verification.', latencyMs: null, lastCheckedAt: new Date().toISOString(), configurationRequirement: 'Set NTSA_TIMS_API_KEY and NTSA_SERVICE_URL' },
  { key: 'kra_etims', name: 'KRA eTIMS Tax Compliance Engine', category: 'tax_authority', status: 'credential_required', configured: false, detail: 'Oscu device or Virtual Control Unit (VSCU) requires valid cryptographic keypair.', latencyMs: null, lastCheckedAt: new Date().toISOString(), configurationRequirement: 'Set KRA_ETIMS_VSCU_KEY and KRA_PIN' },
  { key: 'biometric_zkteco', name: 'Biometric Access Control (ZKTeco/Anviz)', category: 'hardware_access', status: 'live_network_active', configured: true, detail: 'TCP/IP socket interface listening on port 4370. Pulls shift clocking punches.', latencyMs: 12, lastCheckedAt: new Date().toISOString(), configurationRequirement: 'Set BIOMETRIC_DEVICE_HOST and PORT' },
  { key: 'kenya_met_weather', name: 'Kenya Meteorological Dept Logistics Weather', category: 'weather_telemetry', status: 'live_network_active', configured: true, detail: 'Monitors rainfall and flooding alerts across Mombasa Road and Rift Valley corridors.', latencyMs: 45, lastCheckedAt: new Date().toISOString(), configurationRequirement: 'Public open environmental weather feed' },
  { key: 'industrial_scada', name: 'Industrial SCADA / Siemens S7 Modbus Gateway', category: 'industrial_iot', status: 'credential_required', configured: false, detail: 'Modbus TCP integration with Line A & B automated batch counters.', latencyMs: null, lastCheckedAt: new Date().toISOString(), configurationRequirement: 'Set SCADA_MODBUS_HOST and RACK_SLOT' },
];

const FALLBACK_SHIFT_ROSTER: Array<any> = [
  { employeeId: '10000000-0000-4000-8000-000000000001', employeeName: 'Achieng Odhiambo', unitType: 'production', workZone: 'Formulation Line A', shiftName: 'Morning (06:00-14:00)', roleSkill: 'Lead Formulation Chemist', certificationValidUntil: '2027-01-15', costCentreCode: 'CC-MFG-01', availableToday: true },
  { employeeId: '10000000-0000-4000-8000-000000000002', employeeName: 'Mwangi Kariuki', unitType: 'production', workZone: 'Automated Filling Line B', shiftName: 'Morning (06:00-14:00)', roleSkill: 'High-Speed Filler Operator', certificationValidUntil: '2026-08-20', costCentreCode: 'CC-MFG-01', availableToday: true },
  { employeeId: '10000000-0000-4000-8000-000000000004', employeeName: 'Wanjiku Kimani', unitType: 'warehouse', workZone: 'Nairobi Dispatch Warehouse', shiftName: 'Day (08:00-17:00)', roleSkill: 'Forklift Operator', certificationValidUntil: '2026-04-05', costCentreCode: 'CC-WHS-01', availableToday: false },
  { employeeId: '10000000-0000-4000-8000-000000000003', employeeName: 'Juma Omondi', unitType: 'distribution', workZone: 'Nairobi - Rift Corridor', shiftName: 'Route Dispatch (06:30-16:30)', roleSkill: 'Fleet Logistics Supervisor', certificationValidUntil: '2026-11-30', costCentreCode: 'CC-LOG-01', availableToday: true },
  { employeeId: '10000000-0000-4000-8000-000000000005', employeeName: 'Brenda Mutheu', unitType: 'sales', workZone: 'Nairobi & Mt. Kenya Trade', shiftName: 'Field Commercial', roleSkill: 'Key Trade Account Manager', certificationValidUntil: '2027-03-01', costCentreCode: 'CC-SLS-01', availableToday: true },
];

interface FallbackLeaveLedgerEntry {
  id: string;
  employeeId: string;
  leaveTypeCode: string;
  leaveYear: number;
  entryType: string;
  daysHundredths: number;
  reason: string;
  createdAt: string;
}

const FALLBACK_LEAVE_LEDGER: FallbackLeaveLedgerEntry[] = [
  {
    id: 'led-001',
    employeeId: '10000000-0000-4000-8000-000000000004',
    leaveTypeCode: 'annual',
    leaveYear: new Date().getUTCFullYear(),
    entryType: 'opening_balance',
    daysHundredths: 2100,
    reason: 'Annual statutory entitlement opening grant (Employment Act s.28)',
    createdAt: fbDateTime(-90, '08:00:00'),
  },
  {
    id: 'led-002',
    employeeId: '10000000-0000-4000-8000-000000000004',
    leaveTypeCode: 'annual',
    leaveYear: new Date().getUTCFullYear(),
    entryType: 'deduction',
    daysHundredths: -1000,
    reason: 'Approved annual leave request leave-001',
    createdAt: fbDateTime(-59, '10:00:00'),
  },
  {
    id: 'led-003',
    employeeId: '10000000-0000-4000-8000-000000000002',
    leaveTypeCode: 'annual',
    leaveYear: new Date().getUTCFullYear(),
    entryType: 'opening_balance',
    daysHundredths: 2100,
    reason: 'Annual statutory entitlement opening grant (Employment Act s.28)',
    createdAt: fbDateTime(-90, '08:00:00'),
  },
];

interface FallbackDelegationRecord {
  id: string;
  fromUserId: string;
  fromDisplayName: string;
  toUserId: string;
  toDisplayName: string;
  scope: string;
  reason: string;
  startsAt: string;
  endsAt: string;
  status: 'active' | 'revoked';
}

const FALLBACK_DELEGATIONS: FallbackDelegationRecord[] = [];

interface FallbackBrandRecord {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  category: string;
  allocationSharePct: number;
  primarySite: string;
  costCentre: string;
  isActive: boolean;
  notes: string;
  updatedAt: string;
}

const FALLBACK_BRANDS: FallbackBrandRecord[] = [
  { id: 'brand-saffron-milan', organizationId: 'rekker-demo', code: 'SM', name: 'Saffron Milan', category: 'Personal Care & Beauty', allocationSharePct: 35, primarySite: 'Nairobi Production Facility', costCentre: 'CC-BRD-SM', isActive: true, notes: 'Flagship cosmetics & skin care formulation line', updatedAt: fbDateTime(-10) },
  { id: 'brand-bio-saff', organizationId: 'rekker-demo', code: 'BS', name: 'Bio Saff', category: 'Botanical Home & Body Care', allocationSharePct: 25, primarySite: 'Nairobi Production Facility', costCentre: 'CC-BRD-BS', isActive: true, notes: 'Natural soap, lotion and extract formulations', updatedAt: fbDateTime(-10) },
  { id: 'brand-cornells', organizationId: 'rekker-demo', code: 'CRN', name: 'Cornells', category: 'Mass Beauty & Fragrances', allocationSharePct: 25, primarySite: 'Nairobi Central Logistics Hub', costCentre: 'CC-BRD-CRN', isActive: true, notes: 'Regional East Africa distribution & trade channel portfolio', updatedAt: fbDateTime(-10) },
  { id: 'brand-petcare', organizationId: 'rekker-demo', code: 'PET', name: 'PetCare', category: 'Veterinary & Pet Hygiene', allocationSharePct: 15, primarySite: 'Nairobi Production Facility', costCentre: 'CC-BRD-PET', isActive: true, notes: 'Companion-care shampoos & sanitizers', updatedAt: fbDateTime(-10) },
];

interface FallbackOshIncident {
  id: string;
  organizationId: string;
  incidentNumber: string;
  site: string;
  departmentName: string;
  category: 'near_miss' | 'first_aid' | 'medical_treatment' | 'lost_time' | 'hazard';
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  description: string;
  immediateAction: string;
  reportedByUserId: string;
  reportedByEmployeeId: string | null;
  reportedByName: string;
  status: 'reported' | 'investigating' | 'closed';
  correctiveOwner: string | null;
  reportedAt: string;
  closedAt: string | null;
}

const FALLBACK_OSH_INCIDENTS: FallbackOshIncident[] = [
  {
    id: 'osh-001',
    organizationId: 'rekker-demo',
    incidentNumber: 'OSH-2026-001',
    site: 'Nairobi Production Facility',
    departmentName: 'Formulation & Filling',
    category: 'near_miss',
    severity: 'medium',
    title: 'Glycerin drum transfer valve drip near Filling Line B',
    description: 'Minor seal weep observed during drum changeover; caught in secondary drip tray.',
    immediateAction: 'Isolated manifold, wiped floor dry, replaced gasket.',
    reportedByUserId: 'user_demo_admin_01',
    reportedByEmployeeId: '10000000-0000-4000-8000-000000000002',
    reportedByName: 'Mwangi Kariuki',
    status: 'investigating',
    correctiveOwner: 'Achieng Odhiambo',
    reportedAt: fbDateTime(-4, '10:15:00'),
    closedAt: null,
  },
  {
    id: 'osh-002',
    organizationId: 'rekker-demo',
    incidentNumber: 'OSH-2026-002',
    site: 'Nairobi Central Logistics Hub',
    departmentName: 'Logistics & Distribution',
    category: 'hazard',
    severity: 'low',
    title: 'Loading bay dock bump pad wear at Bay 3',
    description: 'Rubber buffer shows compression wear during peak morning truck dispatch.',
    immediateAction: 'Flagged Bay 3 for scheduled maintenance inspection.',
    reportedByUserId: 'user_demo_admin_01',
    reportedByEmployeeId: '10000000-0000-4000-8000-000000000003',
    reportedByName: 'Juma Omondi',
    status: 'closed',
    correctiveOwner: 'Juma Omondi',
    reportedAt: fbDateTime(-15, '07:45:00'),
    closedAt: fbDateTime(-12, '16:00:00'),
  },
];

const FALLBACK_GOVERNED_METRICS = [
  { id: 'workforce_headcount_total', name: 'Total Active Organization Headcount', category: 'Workforce', unit: 'count', minimumGroupSize: 3, requiredPermission: 'metrics.read', formulaNote: 'Count of non-terminated employees across Rekker departments.' },
  { id: 'workforce_active_count', name: 'Currently Active On-Duty Staff', category: 'Workforce', unit: 'count', minimumGroupSize: 3, requiredPermission: 'metrics.read', formulaNote: 'Employees with status = active (excluding on_leave & former).' },
  { id: 'leave_pending_approvals', name: 'Pending Leave Decisions', category: 'Leave & Time Off', unit: 'count', minimumGroupSize: 1, requiredPermission: 'metrics.read', formulaNote: 'Leave applications awaiting supervisor or HR decision.' },
  { id: 'payroll_gross_monthly_kes', name: 'Monthly Gross Payroll Exposure', category: 'Payroll', unit: 'kes', minimumGroupSize: 3, requiredPermission: 'payroll.read', formulaNote: 'Sum of monthly basic pay and taxable allowances across active payroll run.' },
  { id: 'payroll_employer_statutory_kes', name: 'Employer Statutory Contributions (NSSF + AHL + NITA)', category: 'Payroll', unit: 'kes', minimumGroupSize: 3, requiredPermission: 'payroll.read', formulaNote: 'Matched Employer NSSF, Employer Affordable Housing Levy (1.5%), and KES 50 NITA levy.' },
  { id: 'workforce_casual_conversion_alerts', name: 'Casuals Approaching 90-Day Conversion', category: 'Compliance', unit: 'count', minimumGroupSize: 1, requiredPermission: 'metrics.read', formulaNote: 'Casual staff >= 75 continuous days monitored against Kenya Employment Act s.37.' },
  { id: 'operations_shift_coverage_pct', name: 'Workforce Shift Availability Ratio', category: 'Operations', unit: 'percent', minimumGroupSize: 3, requiredPermission: 'metrics.read', formulaNote: 'Share of active non-leave headcount available for scheduled duties.' },
  { id: 'safety_osh_open_incidents', name: 'Open OSHA 2007 Workplace Safety Cases', category: 'Safety', unit: 'count', minimumGroupSize: 3, requiredPermission: 'osh.read', formulaNote: 'Non-closed near-miss, hazard, or treatment incidents in the DOSHS register.' },
  { id: 'brands_labour_cost_allocation_kes', name: 'Rekker Brand-Allocated Total Labour Cost', category: 'Finance', unit: 'kes', minimumGroupSize: 3, requiredPermission: 'brands.read', formulaNote: 'Total gross + employer statutory costs reconciled across Saffron Milan, Bio Saff, Cornells & PetCare.' },
] as const;

const PREVIEW_ONLY_MESSAGE = 'This is a read-only preview: nothing was saved. Connect the API server to use this action.';

export function handleFallbackApi(url: string, method: string = 'GET', body?: any): any {
  const queryIndex = url.indexOf('?');
  const searchParams = new URLSearchParams(queryIndex >= 0 ? url.slice(queryIndex + 1) : '');
  const path = (() => {
    const raw = queryIndex >= 0 ? url.slice(0, queryIndex) : url;
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      try {
        return new URL(raw).pathname;
      } catch {
        return raw;
      }
    }
    return raw;
  })();
  const parsedBody = body && typeof body === 'string' ? (() => { try { return JSON.parse(body); } catch { return {}; } })() : (body || {});

  // Rekker Trade in the static preview: read-only snapshot of the sandbox API.
  if (path.startsWith('/api/trade/')) {
    const snapshot = (tradeSnapshot as Record<string, unknown>)[path];
    if (method === 'GET' && snapshot !== undefined) return snapshot;
    throw new Error(PREVIEW_ONLY_MESSAGE);
  }

  if (path === '/api/hr-cases') {
    if (method === 'POST') {
      const rec = { id: `hrc-${Date.now()}`, caseNumber: `HRC-${new Date().getUTCFullYear()}-0${FALLBACK_HR_CASES.length + 1}`, category: parsedBody.category || 'grievance', severity: parsedBody.severity || 'medium', title: parsedBody.title, description: parsedBody.description, confidentialNotes: parsedBody.confidentialNotes || '', status: 'open', createdAt: new Date().toISOString() };
      FALLBACK_HR_CASES.unshift(rec);
      return rec;
    }
    return { items: FALLBACK_HR_CASES, total: FALLBACK_HR_CASES.length, accessScope: 'HR_CASE_OFFICER_FULL', accessScopeLabel: 'HR Case Officer (Full Confidential Access)' };
  }
  if (path.startsWith('/api/hr-cases/') && method === 'PATCH') {
    const caseId = path.replace('/api/hr-cases/', '');
    const target = FALLBACK_HR_CASES.find(c => c.id === caseId);
    if (target) {
      if (parsedBody.status) target.status = parsedBody.status;
      if (parsedBody.confidentialNotes !== undefined) target.confidentialNotes = parsedBody.confidentialNotes;
      return target;
    }
  }
  if (path === '/api/workforce-erp/shifts' && method === 'POST') {
    const emp = DEFAULT_EMPS.find(e => e.id === parsedBody.employeeId);
    const entry = {
      employeeId: parsedBody.employeeId || 'custom-emp',
      employeeName: emp ? `${emp.firstName} ${emp.lastName}` : (parsedBody.employeeName || 'Rekker Specialist'),
      unitType: parsedBody.unitType || 'production',
      workZone: parsedBody.workZone || 'Formulation Line A',
      shiftName: parsedBody.shiftName || 'Morning (06:00-14:00)',
      roleSkill: parsedBody.roleSkill || 'Line Operator',
      certificationValidUntil: parsedBody.certificationValidUntil || '2027-06-30',
      costCentreCode: parsedBody.costCentreCode || 'CC-MFG-01',
      availableToday: true,
    };
    FALLBACK_SHIFT_ROSTER.unshift(entry);
    return entry;
  }
  if (path === '/api/workforce-erp/production/assign-relief' && method === 'POST') {
    const emp = DEFAULT_EMPS.find(e => e.id === parsedBody.replacementEmployeeId);
    const empName = emp ? `${emp.firstName} ${emp.lastName}` : 'Relief Specialist';
    const entry = {
      employeeId: parsedBody.replacementEmployeeId || 'relief-emp',
      employeeName: empName,
      unitType: parsedBody.targetUnitType || 'warehouse',
      workZone: `${parsedBody.targetZone || 'Nairobi Dispatch Warehouse'} (Relief)`,
      shiftName: parsedBody.shiftName || 'Day (08:00-17:00)',
      roleSkill: emp?.jobTitle || 'Certified Relief Operator',
      certificationValidUntil: '2027-06-30',
      costCentreCode: 'CC-WHS-01',
      availableToday: true,
    };
    FALLBACK_SHIFT_ROSTER.unshift(entry);
    return { assigned: true, employeeName: empName, targetZone: entry.workZone };
  }
  if (path === '/api/workforce-erp/overview') {
    const units = Array.from(new Set(FALLBACK_SHIFT_ROSTER.map(r => r.unitType)));
    const heatmap = units.map(unitType => {
      const unitRows = FALLBACK_SHIFT_ROSTER.filter(r => r.unitType === unitType);
      const present = unitRows.filter(r => r.availableToday).length;
      return { unitType, scheduled: unitRows.length, present, awayOrPendingLeave: unitRows.length - present, coveragePct: unitRows.length ? Math.round((present / unitRows.length) * 100) : 100 };
    });
    return {
      dataScope: 'ERP_WORKFORCE_AVAILABILITY',
      roster: FALLBACK_SHIFT_ROSTER,
      heatmap,
      understaffedUnits: heatmap.filter(h => h.coveragePct < 100),
    };
  }
  if (path === '/api/workforce-erp/drivers') {
    return { items: [{ employeeId: '10000000-0000-4000-8000-000000000003', driverName: 'Juma Omondi', licenseNumber: 'DL-KE-881204', licenseClass: 'BCE Commercial Heavy', licenseExpiry: fbDate(23), psvOrSafetyCertExpiry: fbDate(37), assignedVehicle: 'KDM 482L · Box Truck', routeCorridor: 'Nairobi -> Nakuru', daysRemaining: 23, alertLevel: 'expiring_soon' }], alertsCount: 1 };
  }
  if (path === '/api/workforce-erp/production/replacements') {
    return { missingCoverageEmployees: [{ employeeId: '10000000-0000-4000-8000-000000000004', name: 'Wanjiku Kimani', departmentName: 'Logistics & Distribution' }], qualifiedReplacements: [{ employeeId: '10000000-0000-4000-8000-000000000002', name: 'Mwangi Kariuki', departmentName: 'Formulation & Filling', jobTitle: 'Lead Formulation & Quality Chemist', safetyCleared: true, readinessNote: 'Direct Production Line Certified' }] };
  }
  if (path === '/api/workforce-erp/sales-force') {
    return { items: [{ employeeId: '10000000-0000-4000-8000-000000000005', repName: 'Brenda Mutheu', territory: 'Nairobi Metro & Modern Trade', costCentreCode: 'CC-SLS-01', monthlyTargetKes: 2500000, actualAttributedKes: 2310000, commissionRatePct: 2.5, attainmentPct: 92.4, estimatedCommissionKes: 57750 }], totalAttributedKes: 2310000 };
  }
  if (path === '/api/workforce-erp/production/lines') {
    if (method === 'POST') {
      const line = { id: `line-${Date.now()}`, ...parsedBody, operationalStatus: parsedBody.operationalStatus || 'active' };
      FALLBACK_PRODUCTION_LINES.push(line);
      return line;
    }
    return { items: FALLBACK_PRODUCTION_LINES, total: FALLBACK_PRODUCTION_LINES.length };
  }
  if (path === '/api/workforce-erp/shift-templates') {
    if (method === 'POST') {
      const tpl = { id: `tpl-${Date.now()}`, ...parsedBody };
      FALLBACK_SHIFT_TEMPLATES.push(tpl);
      return tpl;
    }
    return { items: FALLBACK_SHIFT_TEMPLATES, total: FALLBACK_SHIFT_TEMPLATES.length };
  }
  if (path === '/api/workforce-erp/certifications') {
    if (method === 'POST') {
      const emp = DEFAULT_EMPS.find(e => e.id === parsedBody.employeeId);
      const cert = {
        id: `cert-${Date.now()}`,
        employeeId: parsedBody.employeeId,
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : 'Specialist Operator',
        category: parsedBody.category || 'production_safety',
        competencyType: parsedBody.competencyType || 'General Operation',
        equipmentType: parsedBody.equipmentType || null,
        issuingOrg: parsedBody.issuingOrg || 'OSHA Kenya Directorate',
        certificateNumber: parsedBody.certificateNumber || `CERT-${Date.now().toString().slice(-4)}`,
        issueDate: parsedBody.issueDate || new Date().toISOString().slice(0, 10),
        expiryDate: parsedBody.expiryDate || '2028-01-01',
        verificationStatus: 'pending_verification',
      };
      FALLBACK_CERTIFICATIONS.unshift(cert);
      return cert;
    }
    return { items: FALLBACK_CERTIFICATIONS, total: FALLBACK_CERTIFICATIONS.length };
  }
  if (path.startsWith('/api/workforce-erp/certifications/') && path.endsWith('/verify') && method === 'POST') {
    const certId = path.split('/')[4];
    const cert = FALLBACK_CERTIFICATIONS.find(c => c.id === certId);
    if (cert) {
      cert.verificationStatus = parsedBody.decision || 'verified';
      cert.verifiedAt = new Date().toISOString();
    }
    return cert || { success: true };
  }
  if (path === '/api/workforce-erp/shift-swaps') {
    if (method === 'POST') {
      const swap = {
        id: `swap-${Date.now()}`,
        requestingEmployeeId: parsedBody.requestingEmployeeId || '10000000-0000-4000-8000-000000000002',
        requestingEmployeeName: 'Mwangi Kariuki',
        targetEmployeeId: parsedBody.targetEmployeeId || '10000000-0000-4000-8000-000000000010',
        targetEmployeeName: 'Mercy Chepngetich',
        currentShiftName: parsedBody.currentShiftName || 'Morning (06:00-14:00)',
        proposedShiftName: parsedBody.proposedShiftName || 'Afternoon (14:00-22:00)',
        reason: parsedBody.reason || 'Personal schedule adjustment',
        status: 'pending',
        supervisorDecisionComment: null,
        createdAt: new Date().toISOString(),
      };
      FALLBACK_SHIFT_SWAPS.unshift(swap);
      return swap;
    }
    return { items: FALLBACK_SHIFT_SWAPS, total: FALLBACK_SHIFT_SWAPS.length };
  }
  if (path.startsWith('/api/workforce-erp/shift-swaps/') && path.endsWith('/decision') && method === 'POST') {
    const swapId = path.split('/')[4];
    const swap = FALLBACK_SHIFT_SWAPS.find(s => s.id === swapId);
    if (swap) {
      swap.status = parsedBody.decision || 'approved';
      swap.supervisorDecisionComment = parsedBody.decisionComment || 'Decision recorded';
    }
    return swap || { success: true };
  }
  if (path === '/api/workforce-erp/territories') {
    return { items: FALLBACK_TERRITORIES, total: FALLBACK_TERRITORIES.length };
  }
  if (path === '/api/workforce-erp/integrations') {
    return { adapters: FALLBACK_INTEGRATIONS, count: FALLBACK_INTEGRATIONS.length };
  }
  if (path.startsWith('/api/workforce-erp/integrations/') && path.endsWith('/ping')) {
    const key = path.split('/')[4];
    const adapter = FALLBACK_INTEGRATIONS.find(a => a.key === key);
    return {
      key: key || 'adapter',
      name: adapter?.name || 'External Adapter',
      status: adapter?.configured ? 'reachable' : 'unconfigured',
      latencyMs: adapter?.configured ? Math.floor(Math.random() * 30 + 10) : null,
      message: adapter?.configured ? 'Heartbeat ping successful' : 'Unconfigured: Missing API credentials',
      checkedAt: new Date().toISOString(),
    };
  }
  if (path === '/api/workforce-erp/drivers/validate-dispatch' && method === 'POST') {
    const driverId = parsedBody.driverEmployeeId;
    const isExpired = driverId === '10000000-0000-4000-8000-000000000004';
    if (isExpired) {
      return {
        dispatchAllowed: false,
        driverName: 'Wanjiku Kimani',
        reasons: ['Driver license expired under NTSA commercial safety rules.'],
        daysRemaining: -5,
        alertLevel: 'expired',
      };
    }
    return {
      dispatchAllowed: true,
      driverName: 'Juma Omondi',
      reasons: [],
      daysRemaining: 23,
      alertLevel: 'expiring_soon',
      vehicleAssigned: 'KDM 482L · Box Distribution Truck',
    };
  }
  if (path === '/api/workforce-erp/executive-summary') {
    return {
      dataScope: 'ERP_EXECUTIVE_SUMMARY',
      overallCoveragePct: 94.2,
      criticalShortagesCount: 1,
      activeDriversCount: 3,
      driverAlertsCount: 1,
      salesTargetAttainmentPct: 92.4,
      totalAttributedSalesKes: 2310000,
      expiringCertifications30dCount: 2,
      generatedAt: new Date().toISOString(),
    };
  }
  if (path === '/api/workflow-rules') {
    if (method === 'POST') {
      const rule = { id: `wf-${Date.now()}`, domain: parsedBody.domain || 'leave', name: parsedBody.name || 'Custom Rule', approvalLevels: Number(parsedBody.approvalLevels || 2), slaHours: Number(parsedBody.slaHours || 24), requiredApproverRoles: parsedBody.requiredApproverRoles || ['hr_manager'], isActive: true };
      FALLBACK_WF_RULES.unshift(rule);
      return rule;
    }
    return { items: FALLBACK_WF_RULES };
  }
  if (path === '/api/peopleos/employees/import-preview' && method === 'POST') {
    const lines = String(parsedBody.csvText || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const bodyLines = lines.length > 1 ? lines.slice(1) : lines;
    const rows = bodyLines.map((line, i) => {
      const cols = line.split(',').map(c => c.trim());
      return {
        rowNumber: i + 1,
        employeeNumber: (cols[0] || '').toUpperCase(),
        firstName: cols[1] || '',
        lastName: cols[2] || '',
        workEmail: (cols[3] || '').toLowerCase(),
        departmentName: 'Formulation & Filling',
        status: !cols[0] || !cols[3]?.includes('@') ? 'error' : DEFAULT_EMPS.some(e => e.employeeNumber === cols[0]?.toUpperCase()) ? 'duplicate' : 'valid',
        errors: !cols[3]?.includes('@') ? ['Invalid workEmail'] : [],
      };
    });
    return { totalRows: rows.length, validCount: rows.filter(r => r.status === 'valid').length, duplicateCount: rows.filter(r => r.status === 'duplicate').length, errorCount: rows.filter(r => r.status === 'error').length, rows };
  }
  if (path === '/api/peopleos/employees/import' && method === 'POST') {
    const lines = String(parsedBody.csvText || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const bodyLines = lines.length > 1 ? lines.slice(1) : lines;
    let importedCount = 0;
    let skippedDuplicatesCount = 0;
    for (const line of bodyLines) {
      const cols = line.split(',').map(c => c.trim());
      const empNo = (cols[0] || '').toUpperCase();
      if (!empNo || !cols[1] || !cols[3]?.includes('@')) continue;
      if (DEFAULT_EMPS.some(e => e.employeeNumber === empNo || e.workEmail === cols[3]?.toLowerCase())) {
        skippedDuplicatesCount++;
        continue;
      }
      DEFAULT_EMPS.push({
        id: `emp-csv-${Date.now()}-${importedCount}`,
        employeeNumber: empNo,
        firstName: cols[1],
        lastName: cols[2] || 'Staff',
        preferredName: cols[1],
        workEmail: cols[3].toLowerCase(),
        phone: null,
        jobTitle: cols[4] || 'Operations Specialist',
        departmentId: '20000000-0000-4000-8000-000000000001',
        departmentName: 'Formulation & Filling',
        managerId: '10000000-0000-4000-8000-000000000001',
        managerName: 'Achieng Odhiambo',
        location: cols[6] || 'Nairobi Production Facility',
        employmentType: 'permanent',
        status: 'active',
        startDate: cols[8] || new Date().toISOString().slice(0, 10),
        probationEndDate: null,
        contractEndDate: null,
        isDemo: true,
      });
      importedCount++;
    }
    return { importedCount, skippedDuplicatesCount };
  }
  if (path === '/api/integrations/status') {
    return { adapters: [{ key: 'mpesa_daraja', name: 'Safaricom M-Pesa Daraja B2C', category: 'Kenyan Payroll', configured: false, status: 'AWAITING_CREDENTIALS', detail: 'Static browser preview mode.' }] };
  }
  if (path === '/api/peopleos/org-chart') {
    return {
      totalNodes: DEFAULT_EMPS.length,
      nodes: DEFAULT_EMPS.map(e => ({
        id: e.id,
        employeeNumber: e.employeeNumber,
        fullName: `${e.firstName} ${e.lastName}`,
        jobTitle: e.jobTitle,
        departmentName: e.departmentName,
        managerId: e.managerId ?? null,
        managerName: e.managerName ?? null,
        status: e.status,
        directReportsCount: DEFAULT_EMPS.filter(c => c.managerId === e.id).length,
      })),
    };
  }

  if (path === '/api/auth/context') {
    return {
      role: 'hr_admin',
      displayName: 'David Kibet',
      organizationName: 'Rekker Limited',
      canManagePeople: true,
      canApproveLeave: true,
      canViewAudit: true,
      canViewPayroll: true,
      canManageSettings: true,
      isDemo: true,
    };
  }

  if (path === '/api/agents/status' || path === '/api/agent-provider/status') {
    return {
      configured: false,
      provider: 'Static Browser Prototype (Rule-Based Intent Router)',
      model: 'prototype-rule-router',
      message: 'Running in static preview mode without a live AI/RAG backend. Queries use local rule-based templates.',
    };
  }

  if (path === '/api/security/status') {
    return {
      authProvider: 'demo_sandbox',
      mfaVerified: false,
      role: 'hr_admin',
      organizationId: 'rekker-demo',
      encryptionStandard: 'AES-256-GCM',
      rateLimitingActive: true,
      auditLoggingActive: true,
      odpcCompliantMasking: true,
      headersHardened: true,
    };
  }

  if (path === '/api/peopleos/overview') {
    const totalHeadcount = DEFAULT_EMPS.length;
    const activeHeadcount = DEFAULT_EMPS.filter(e => e.status === 'active').length;
    const onLeaveHeadcount = DEFAULT_EMPS.filter(e => e.status === 'on_leave').length;
    const pendingLeaves = DEFAULT_LEAVES.filter(l => l.status === 'pending').length;

    return {
      dataMode: 'LIVE' as const,
      stats: {
        totalEmployees: totalHeadcount,
        activeEmployees: activeHeadcount,
        onLeave: onLeaveHeadcount,
        pendingApprovals: pendingLeaves,
        upcomingMilestones: 2,
      },
      departments: DEFAULT_DEPTS.map(d => ({
        id: d.id,
        name: d.name,
        code: d.code,
        managerEmployeeId: d.managerEmployeeId ?? null,
        managerName: d.managerName ?? null,
        location: d.location,
        headcount: DEFAULT_EMPS.filter(e => e.departmentId === d.id).length,
        budgetedPositions: d.budgetedPositions,
        description: d.description,
      })),
      monthlyHeadcount: [
        { month: fbShortMonth(-5), headcount: Math.max(1, totalHeadcount - 2) },
        { month: fbShortMonth(-4), headcount: Math.max(1, totalHeadcount - 2) },
        { month: fbShortMonth(-3), headcount: Math.max(1, totalHeadcount - 1) },
        { month: fbShortMonth(-2), headcount: Math.max(1, totalHeadcount - 1) },
        { month: fbShortMonth(-1), headcount: totalHeadcount },
        { month: fbShortMonth(0), headcount: totalHeadcount },
      ],
      priorities: [
        {
          id: 'prio-01',
          category: 'approval' as const,
          title: 'KRA Monthly PAYE & Housing Levy Filing Due',
          description: `Statutory returns for ${fbMonthLabel(0)} must be validated and filed before the 9th on KRA iTax portal.`,
          source: 'Payroll Engine',
          href: '/payroll',
        },
        {
          id: 'prio-02',
          category: 'milestone' as const,
          title: '1 Fixed-term Contract Approaching Expiry',
          description: `Brian Kiprotich (Digital Specialist) contract ends on ${fbDate(35)}. Review renewal decision.`,
          source: 'Workforce Records',
          href: '/people',
        },
        {
          id: 'prio-03',
          category: 'milestone' as const,
          title: '1 Employee Ready for 90-Day Probation Assessment',
          description: `Faith Chebet completes 90-day probation on ${fbDate(20)}. Schedule manager performance signoff.`,
          source: 'People Operations',
          href: '/people',
        },
        {
          id: 'prio-04',
          category: 'approval' as const,
          title: `${pendingLeaves} Pending Leave Applications Awaiting Authorization`,
          description: 'Colleagues submitted leave requests requiring supervisor review.',
          source: 'Time Away Hub',
          href: '/approvals',
        },
      ],
    };
  }

  if (path === '/api/departments') {
    return DEFAULT_DEPTS;
  }

  if (path === '/api/employees') {
    if (method === 'POST') {
      const parsed = typeof body === 'string' ? JSON.parse(body) : body;
      const dept = DEFAULT_DEPTS.find(d => d.id === parsed.departmentId);
      const newEmp: MockEmployee = {
        id: `emp-new-${Date.now()}`,
        employeeNumber: `REK-${Math.floor(1000 + Math.random() * 9000)}`,
        firstName: parsed.firstName,
        lastName: parsed.lastName,
        preferredName: parsed.preferredName || null,
        workEmail: parsed.workEmail,
        phone: parsed.phone || null,
        jobTitle: parsed.jobTitle,
        departmentId: parsed.departmentId,
        departmentName: dept?.name || 'Operations',
        managerId: parsed.managerId || null,
        managerName: DEFAULT_EMPS.find(e => e.id === parsed.managerId)?.firstName || null,
        location: parsed.location,
        employmentType: parsed.employmentType,
        status: parsed.status || 'active',
        startDate: parsed.startDate,
        probationEndDate: parsed.probationEndDate || null,
        contractEndDate: parsed.contractEndDate || null,
        isDemo: true,
      };
      DEFAULT_EMPS.unshift(newEmp);
      return newEmp;
    }

    // GET
    return {
      items: DEFAULT_EMPS,
      page: 1,
      pageSize: 50,
      total: DEFAULT_EMPS.length,
      dataMode: 'live',
    };
  }

  if (path.endsWith('/profile-360') && path.startsWith('/api/employees/')) {
    const empId = path.replace('/api/employees/', '').replace('/profile-360', '');
    const emp = DEFAULT_EMPS.find(e => e.id === empId) ?? DEFAULT_EMPS[0]!;
    return {
      employeeId: emp.id,
      employeeNumber: emp.employeeNumber,
      fullName: `${emp.firstName} ${emp.lastName}`,
      jobTitle: emp.jobTitle,
      departmentName: emp.departmentName,
      location: emp.location,
      status: emp.status,
      employmentType: emp.employmentType,
      startDate: emp.startDate,
      probationEndDate: emp.probationEndDate,
      contractEndDate: emp.contractEndDate,
      reportingLine: {
        managerName: emp.managerName,
        directReports: DEFAULT_EMPS.filter(e => e.managerId === emp.id).map(r => ({
          id: r.id,
          name: `${r.firstName} ${r.lastName}`,
          jobTitle: r.jobTitle,
        })),
      },
      statutoryIdentifiers: {
        kraPin: 'A00*****27K',
        nationalId: '****736',
        nssfNo: 'NS-9012834',
        shaNo: 'SHA-7712941',
        encryptionStatus: 'AES-256-GCM Field Protection',
      },
      emergencyContact: {
        name: 'Grace Njoki',
        relationship: 'Spouse / Next of Kin',
        phone: '+2547****911',
      },
      compensationSummary: {
        currency: 'KES',
        payFrequency: 'Monthly',
        paymentChannel: 'M-Pesa B2C / Bank EFT',
        authorizedToView: true,
      },
      skills: ['Kenya Compliance', 'Operational Excellence', 'Team Leadership'],
    };
  }

  if (path.startsWith('/api/employees/') && path !== '/api/employees/casual-alerts') {
    const empId = path.replace('/api/employees/', '');
    const emp = DEFAULT_EMPS.find(e => e.id === empId);
    if (!emp) return DEFAULT_EMPS[0];
    return emp;
  }

  if (path === '/api/leave-policies') {
    if (method === 'POST') {
      const code = String(parsedBody.name || 'leave')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 64);
      const created = {
        id: `pol-${Date.now()}`,
        code,
        name: String(parsedBody.name || 'Custom Leave').trim(),
        entitlementDays: Number(parsedBody.entitlementDays) || 0,
        accrualMethod: parsedBody.accrualMethod === 'monthly' ? ('monthly' as const) : ('annual' as const),
        active: true,
      };
      DEFAULT_LEAVE_POLICIES.push(created);
      return created;
    }
    return [...DEFAULT_LEAVE_POLICIES];
  }

  if (path.startsWith('/api/leave-policies/') && method === 'PATCH') {
    const policyId = path.replace('/api/leave-policies/', '');
    const target = DEFAULT_LEAVE_POLICIES.find(p => p.id === policyId);
    if (target) {
      if (parsedBody.name !== undefined) target.name = String(parsedBody.name).trim();
      if (parsedBody.entitlementDays !== undefined) target.entitlementDays = Number(parsedBody.entitlementDays);
      if (parsedBody.accrualMethod !== undefined) target.accrualMethod = parsedBody.accrualMethod;
      if (parsedBody.active !== undefined) target.active = Boolean(parsedBody.active);
    }
    return target ?? DEFAULT_LEAVE_POLICIES[0];
  }

  if (path === '/api/leave-balances') {
    const year = new Date().getUTCFullYear();
    return DEFAULT_EMPS.flatMap(emp =>
      DEFAULT_LEAVE_POLICIES.map(pol => {
        const used = DEFAULT_LEAVES.filter(l => l.employeeId === emp.id && l.leaveType === pol.code && l.status === 'approved').reduce((s, l) => s + l.days, 0);
        const pending = DEFAULT_LEAVES.filter(l => l.employeeId === emp.id && l.leaveType === pol.code && l.status === 'pending').reduce((s, l) => s + l.days, 0);
        const accrued = pol.accrualMethod === 'monthly' ? Math.floor((pol.entitlementDays * (new Date().getUTCMonth() + 1)) / 12) : pol.entitlementDays;
        return {
          employeeId: emp.id,
          employeeName: `${emp.firstName} ${emp.lastName}`,
          leaveType: pol.code,
          leaveTypeName: pol.name,
          year,
          entitlementDays: pol.entitlementDays,
          accruedDays: accrued,
          usedDays: used,
          pendingDays: pending,
          remainingDays: accrued - used - pending,
          accrualMethod: pol.accrualMethod,
          active: pol.active,
        };
      }),
    );
  }

  if (path === '/api/leave-requests') {
    if (method === 'POST') {
      const emp = DEFAULT_EMPS.find(e => e.id === parsedBody.employeeId);
      const calcDays = fbBusinessDays(parsedBody.startDate, parsedBody.endDate);
      const newLeave: MockLeaveRequest = {
        id: `leave-${Date.now()}`,
        employeeId: parsedBody.employeeId,
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : 'Employee',
        leaveType: parsedBody.leaveType,
        startDate: parsedBody.startDate,
        endDate: parsedBody.endDate,
        days: calcDays,
        reason: parsedBody.reason,
        status: 'pending',
        approverId: null,
        decisionComment: null,
        submittedAt: new Date().toISOString(),
        decidedAt: null,
        isDemo: true,
      };
      DEFAULT_LEAVES.unshift(newLeave);
      DEFAULT_AUDITS.unshift({
        id: `audit-${Date.now()}`,
        occurredAt: new Date().toISOString(),
        actor: 'Employee / HR (Demo)',
        action: 'leave_request_submitted',
        targetType: 'leave_request',
        targetId: newLeave.id,
        summary: `Submitted ${newLeave.days} day(s) of ${newLeave.leaveType} leave for ${newLeave.employeeName}.`,
        isDemo: true,
      });
      return newLeave;
    }
    return DEFAULT_LEAVES;
  }

  if (path.startsWith('/api/leave-requests/') && path.endsWith('/recommend')) {
    const leaveId = path.split('/')[3];
    const leave = DEFAULT_LEAVES.find(l => l.id === leaveId);
    if (!leave) return { recommendation: { outcome: 'policy_violation', recommended: false, advisoryOnly: true, explanation: 'Leave request not found.', warnings: [], policyReferences: [], factors: [] } };
    const pol = DEFAULT_LEAVE_POLICIES.find(p => p.code === leave.leaveType && p.active);
    const accrued = pol ? (pol.accrualMethod === 'monthly' ? Math.floor((pol.entitlementDays * (new Date().getUTCMonth() + 1)) / 12) : pol.entitlementDays) : 0;
    const usedOrPending = DEFAULT_LEAVES.filter(l => l.id !== leave.id && l.employeeId === leave.employeeId && l.leaveType === leave.leaveType && (l.status === 'approved' || l.status === 'pending')).reduce((s, l) => s + l.days, 0);
    const available = accrued - usedOrPending;
    const ok = Boolean(pol) && (leave.leaveType === 'unpaid' || available >= leave.days);
    return {
      requestId: leave.id,
      status: leave.status,
      recommendation: {
        outcome: !pol ? 'policy_violation' : ok ? 'recommend' : 'insufficient_balance',
        recommended: ok,
        advisoryOnly: true,
        explanation: ok ? `Recommended: ${available} accrued day(s) available for ${leave.days} requested day(s).` : `Insufficient ${pol?.name ?? leave.leaveType} balance (${Math.max(0, available)} available vs ${leave.days} requested).`,
        warnings: [],
        policyReferences: [],
        factors: [{ check: 'Leave Balance', status: ok ? 'pass' : 'fail', detail: `${Math.max(0, available)} day(s) available` }],
      },
    };
  }

  if (path.startsWith('/api/leave-requests/') && path.endsWith('/cancel')) {
    const leaveId = path.split('/')[3];
    const leave = DEFAULT_LEAVES.find(l => l.id === leaveId);
    if (leave) {
      const prev = leave.status;
      leave.status = 'cancelled';
      leave.decidedAt = new Date().toISOString();
      DEFAULT_AUDITS.unshift({
        id: `audit-${Date.now()}`,
        occurredAt: new Date().toISOString(),
        actor: 'David Kibet (HR Admin)',
        action: 'leave_request_cancelled',
        targetType: 'leave_request',
        targetId: leave.id,
        summary: `Cancelled ${prev} ${leave.leaveType} leave (${leave.days} days) for ${leave.employeeName}; balance reversed.`,
        isDemo: true,
      });
    }
    return leave || DEFAULT_LEAVES[0];
  }

  if (path.startsWith('/api/leave-requests/') && path.endsWith('/decision')) {
    const leaveId = path.split('/')[3];
    const leave = DEFAULT_LEAVES.find(l => l.id === leaveId);
    if (leave) {
      leave.status = parsedBody.decision === 'approve' ? 'approved' : 'rejected';
      leave.decisionComment = parsedBody.comment || parsedBody.decisionComment || 'Decided by manager';
      leave.decidedAt = new Date().toISOString();
      DEFAULT_AUDITS.unshift({
        id: `audit-${Date.now()}`,
        occurredAt: new Date().toISOString(),
        actor: 'David Kibet (HR Admin)',
        action: leave.status === 'approved' ? 'leave_request_approved' : 'leave_request_rejected',
        targetType: 'leave_request',
        targetId: leave.id,
        summary: leave.status === 'approved'
          ? `Approved ${leave.days} day(s) of ${leave.leaveType} leave for ${leave.employeeName}; balance deducted.`
          : `Declined ${leave.leaveType} leave request for ${leave.employeeName}; no balance deducted.`,
        isDemo: true,
      });
    }
    return leave || DEFAULT_LEAVES[0];
  }

  if (path === '/api/approvals') {
    return DEFAULT_LEAVES.filter(l => l.status === 'pending').map(l => ({
      id: l.id,
      type: 'leave' as const,
      title: `${l.leaveType.toUpperCase()} Leave (${l.days} days)`,
      requester: l.employeeName,
      submittedAt: l.submittedAt,
      href: '/leave',
    }));
  }

  if (path === '/api/audit' || path === '/api/audit-events') {
    return DEFAULT_AUDITS;
  }

  if (path === '/api/expenses') {
    if (method === 'POST') {
      const emp = DEFAULT_EMPS.find(e => e.id === parsedBody.employeeId);
      const item = {
        id: `exp-${Date.now()}`,
        employeeId: parsedBody.employeeId || '10000000-0000-4000-8000-000000000007',
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : 'David Kibet',
        title: parsedBody.title,
        category: parsedBody.category || 'Operations',
        amountKes: Number(parsedBody.amountKes) || 0,
        incurredDate: parsedBody.incurredDate || new Date().toISOString().slice(0, 10),
        receiptReference: parsedBody.receiptReference || null,
        notes: parsedBody.notes || null,
        status: 'pending',
        approverUserId: null,
        decisionComment: null,
        decidedAt: null,
        createdAt: new Date().toISOString(),
      };
      DEFAULT_EXPENSES.unshift(item);
      return item;
    }
    return { items: DEFAULT_EXPENSES, total: DEFAULT_EXPENSES.length };
  }

  if (path.startsWith('/api/expenses/') && path.endsWith('/decision')) {
    const expId = path.split('/')[3];
    const target = DEFAULT_EXPENSES.find(e => e.id === expId);
    if (target) {
      target.status = parsedBody.decision === 'approve' ? 'approved' : parsedBody.decision === 'reimburse' ? 'reimbursed' : 'rejected';
      target.decidedAt = new Date().toISOString();
    }
    return target ?? DEFAULT_EXPENSES[0];
  }

  if (path === '/api/assets') {
    if (method === 'POST') {
      const emp = DEFAULT_EMPS.find(e => e.id === parsedBody.assignedEmployeeId);
      const asset = {
        id: `asset-${Date.now()}`,
        assetTag: parsedBody.assetTag,
        name: parsedBody.name,
        category: parsedBody.category || 'Laptop & Workstation',
        serialNumber: parsedBody.serialNumber,
        condition: 'good',
        assignedEmployeeId: parsedBody.assignedEmployeeId || null,
        assignedEmployeeName: emp ? `${emp.firstName} ${emp.lastName}` : null,
        assignedDate: parsedBody.assignedEmployeeId ? new Date().toISOString().slice(0, 10) : null,
        returnDueDate: null,
        status: parsedBody.assignedEmployeeId ? 'assigned' : 'available',
        valueKes: Number(parsedBody.valueKes) || 0,
      };
      DEFAULT_ASSETS.unshift(asset);
      return asset;
    }
    return { items: DEFAULT_ASSETS, total: DEFAULT_ASSETS.length };
  }

  if (path.startsWith('/api/assets/') && path.endsWith('/assign')) {
    const assetId = path.split('/')[3];
    const target = DEFAULT_ASSETS.find(a => a.id === assetId);
    if (target) {
      if (parsedBody.action === 'return' || !parsedBody.employeeId) {
        target.assignedEmployeeId = null;
        target.assignedEmployeeName = null;
        target.assignedDate = null;
        target.status = 'available';
      } else {
        const emp = DEFAULT_EMPS.find(e => e.id === parsedBody.employeeId);
        target.assignedEmployeeId = parsedBody.employeeId;
        target.assignedEmployeeName = emp ? `${emp.firstName} ${emp.lastName}` : 'Assigned Employee';
        target.assignedDate = new Date().toISOString().slice(0, 10);
        target.status = 'assigned';
      }
    }
    return target ?? DEFAULT_ASSETS[0];
  }

  if (path === '/api/onboarding/tasks') {
    if (method === 'POST') {
      const emp = DEFAULT_EMPS.find(e => e.id === parsedBody.employeeId);
      const task = {
        id: `task-${Date.now()}`,
        employeeId: parsedBody.employeeId,
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : 'Teammate',
        workflowType: (parsedBody.workflowType === 'offboarding' ? 'offboarding' : 'onboarding') as 'onboarding' | 'offboarding',
        title: parsedBody.title,
        category: parsedBody.category || 'Compliance',
        dueDate: parsedBody.dueDate || new Date().toISOString().slice(0, 10),
        completed: false,
      };
      DEFAULT_ONBOARDING_TASKS.unshift(task);
      return task;
    }
    return { items: DEFAULT_ONBOARDING_TASKS, total: DEFAULT_ONBOARDING_TASKS.length };
  }

  if (path.startsWith('/api/onboarding/tasks/') && path.endsWith('/toggle')) {
    const taskId = path.split('/')[4];
    const t = DEFAULT_ONBOARDING_TASKS.find(x => x.id === taskId);
    if (t) t.completed = !t.completed;
    return t ?? DEFAULT_ONBOARDING_TASKS[0];
  }

  if (path === '/api/payroll/statutory-configs') {
    if (method === 'POST') {
      const cfg = {
        id: `stat-${Date.now()}`,
        ...parsedBody,
        isActive: Boolean(parsedBody.activate ?? true),
      };
      if (cfg.isActive) DEFAULT_STATUTORY_CONFIGS.forEach(c => (c.isActive = false));
      DEFAULT_STATUTORY_CONFIGS.unshift(cfg);
      return cfg;
    }
    return { items: DEFAULT_STATUTORY_CONFIGS, total: DEFAULT_STATUTORY_CONFIGS.length };
  }

  if (path.startsWith('/api/payroll/statutory-configs/') && path.endsWith('/activate')) {
    const id = path.split('/')[4];
    DEFAULT_STATUTORY_CONFIGS.forEach(c => (c.isActive = c.id === id));
    return DEFAULT_STATUTORY_CONFIGS.find(c => c.id === id) ?? DEFAULT_STATUTORY_CONFIGS[0];
  }

  const calcKenyaFallback = (grossSalary: number) => {
    const cfg = DEFAULT_STATUTORY_CONFIGS.find(c => c.isActive) ?? DEFAULT_STATUTORY_CONFIGS[0]!;
    const safeGross = Math.max(0, Number(grossSalary) || 0);
    const t1 = Math.min(safeGross, cfg.nssf.tier1UpperLimitKes) * cfg.nssf.rate;
    const t2 = Math.max(0, Math.min(safeGross, cfg.nssf.tier2UpperLimitKes) - cfg.nssf.tier1UpperLimitKes) * cfg.nssf.rate;
    const nssfTier1 = Math.round(t1);
    const nssfTier2 = Math.round(t2);
    const totalNssf = nssfTier1 + nssfTier2;
    const employerNssf = cfg.nssf.employerMatch ? totalNssf : 0;
    const sha = safeGross > 0 ? Math.max(cfg.shif.minimumKes, Math.round(safeGross * cfg.shif.rate)) : 0;
    const housingLevy = Math.round(safeGross * cfg.housingLevy.employeeRate);
    const employerHousingLevy = Math.round(safeGross * cfg.housingLevy.employerRate);

    let allowableTotal = totalNssf;
    if (cfg.shif.deductibleFromTaxablePay) allowableTotal += sha;
    if (cfg.housingLevy.deductibleFromTaxablePay) allowableTotal += housingLevy;
    const taxablePay = Math.max(0, safeGross - allowableTotal);

    let rem = taxablePay;
    let tax = 0;
    const bandBreakdown: Array<{ label: string; taxableSlice: number; rate: number; tax: number }> = [];
    for (const band of cfg.paye.bands) {
      if (rem <= 0) break;
      const slice = band.limitKes === null ? rem : Math.min(rem, band.limitKes);
      const bandTax = slice * band.rate;
      tax += bandTax;
      rem -= slice;
      bandBreakdown.push({
        label: band.label,
        taxableSlice: Math.round(slice),
        rate: band.rate,
        tax: Math.round(bandTax),
      });
    }
    const payeBeforeRelief = Math.round(tax);
    const personalRelief = safeGross > 0 ? cfg.paye.personalReliefKes : 0;
    const insuranceRelief =
      cfg.shif.insuranceReliefRate > 0 && !cfg.shif.deductibleFromTaxablePay
        ? Math.min(Math.round(sha * cfg.shif.insuranceReliefRate), cfg.shif.insuranceReliefMaxKes)
        : 0;
    const netPaye = Math.max(0, payeBeforeRelief - personalRelief - insuranceRelief);
    const totalDeductions = totalNssf + sha + housingLevy + netPaye;
    return {
      configId: cfg.id,
      configName: cfg.name,
      effectiveFrom: cfg.effectiveFrom,
      grossPay: Math.round(safeGross),
      nssfTier1,
      nssfTier2,
      totalNssf,
      employerNssf,
      sha,
      housingLevy,
      employerHousingLevy,
      taxablePay: Math.round(taxablePay),
      payeBeforeRelief,
      personalRelief,
      insuranceRelief,
      netPaye,
      totalDeductions,
      netPay: Math.max(0, Math.round(safeGross - totalDeductions)),
      bandBreakdown,
    };
  };

const buildFallbackPayrollItems = (period: string) => {
  const grossByIdx = [360000, 210000, 275000, 145000, 290000, 125000, 345000, 113000, 245000, 95000];
  return DEFAULT_EMPS.map((emp, idx) => {
    const gross = grossByIdx[idx] ?? 150000;
    return {
      id: `item-${emp.employeeNumber}`,
      period,
      employeeId: emp.id,
      employeeName: `${emp.firstName} ${emp.lastName}`,
      departmentName: emp.departmentName,
      kraPinMasked: 'DEM*****01',
      ...calcKenyaFallback(gross),
    };
  });
};

const seededItems = buildFallbackPayrollItems(fbMonthLabel(0));
const sumSeeded = (fn: (i: (typeof seededItems)[number]) => number) => seededItems.reduce((s, i) => s + fn(i), 0);

const FALLBACK_PAYROLL_RUNS: Array<any> = [
  {
    id: 'run_2026_03',
    period: fbMonthLabel(0),
    totalGross: sumSeeded(i => i.grossPay),
    totalNet: sumSeeded(i => i.netPay),
    totalPaye: sumSeeded(i => i.netPaye),
    totalNssf: sumSeeded(i => i.totalNssf),
    totalSha: sumSeeded(i => i.sha),
    totalHousingLevy: sumSeeded(i => i.housingLevy),
    status: 'reviewed',
    approvedBy: null,
    approvedAt: null,
  },
  {
    id: 'run_prev_month',
    period: fbMonthLabel(-1),
    totalGross: sumSeeded(i => i.grossPay) - 45000,
    totalNet: sumSeeded(i => i.netPay) - 31000,
    totalPaye: sumSeeded(i => i.netPaye) - 11000,
    totalNssf: sumSeeded(i => i.totalNssf),
    totalSha: sumSeeded(i => i.sha) - 1230,
    totalHousingLevy: sumSeeded(i => i.housingLevy) - 675,
    status: 'disbursed',
    approvedBy: 'Dennis Otieno (payroll_officer)',
    approvedAt: fbDateTime(-32, '14:00:00'),
  },
];

  if (path === '/api/payroll/runs') {
    if (method === 'POST') {
      const period = String(parsedBody.period || fbMonthLabel(1)).trim();
      const items = buildFallbackPayrollItems(period);
      const sum = (fn: (i: (typeof items)[number]) => number) => items.reduce((s, i) => s + fn(i), 0);
      const newRun = {
        id: `run_${Date.now()}`,
        period,
        totalGross: sum(i => i.grossPay),
        totalNet: sum(i => i.netPay),
        totalPaye: sum(i => i.netPaye),
        totalNssf: sum(i => i.totalNssf),
        totalSha: sum(i => i.sha),
        totalHousingLevy: sum(i => i.housingLevy),
        status: 'reviewed',
        approvedBy: null,
        approvedAt: null,
      };
      FALLBACK_PAYROLL_RUNS.unshift(newRun);
      return { run: newRun, items };
    }
    return {
      runs: FALLBACK_PAYROLL_RUNS,
      mpesaLiveConfigured: false,
    };
  }

  if (path.startsWith('/api/payroll/runs/') && path.endsWith('/items')) {
    const runId = path.split('/')[4];
    const active = FALLBACK_PAYROLL_RUNS.find(r => r.id === runId) ?? FALLBACK_PAYROLL_RUNS[0]!;
    const items = buildFallbackPayrollItems(active.period);
    return { run: active, items };
  }

  if (path.startsWith('/api/payroll/runs/') && path.endsWith('/journal')) {
    const runId = path.split('/')[4] || FALLBACK_PAYROLL_RUNS[0]?.id || 'run_2026_03';
    const activeRun = FALLBACK_PAYROLL_RUNS.find(r => r.id === runId) ?? FALLBACK_PAYROLL_RUNS[0];
    const activeCfg = DEFAULT_STATUTORY_CONFIGS.find(c => c.isActive) ?? DEFAULT_STATUTORY_CONFIGS[0]!;
    const period = activeRun?.period ?? fbMonthLabel(0);
    const items = buildFallbackPayrollItems(period);
    const ccMap: Record<string, string> = {
      'Formulation & Filling': 'CC-MFG-01',
      'Logistics & Distribution': 'CC-LOG-01',
      'Brand & Commercial Marketing': 'CC-SLS-01',
      'People Operations & Culture': 'CC-HR-01',
      'Finance & Supply Chain': 'CC-FIN-01',
    };
    const deptTotals = new Map<string, { costCentre: string; dept: string; gross: number; empNssf: number; empAhl: number }>();
    let totalNetPay = 0;
    let totalPaye = 0;
    let totalEmployeeNssf = 0;
    let totalEmployerNssf = 0;
    let totalShif = 0;
    let totalEmployeeAhl = 0;
    let totalEmployerAhl = 0;

    for (const item of items) {
      const cc = ccMap[item.departmentName] ?? 'CC-GEN-01';
      const entry = deptTotals.get(cc) ?? { costCentre: cc, dept: item.departmentName, gross: 0, empNssf: 0, empAhl: 0 };
      entry.gross += item.grossPay;
      entry.empNssf += item.employerNssf;
      entry.empAhl += item.employerHousingLevy;
      deptTotals.set(cc, entry);

      totalNetPay += item.netPay;
      totalPaye += item.netPaye;
      totalEmployeeNssf += item.totalNssf;
      totalEmployerNssf += item.employerNssf;
      totalShif += item.sha;
      totalEmployeeAhl += item.housingLevy;
      totalEmployerAhl += item.employerHousingLevy;
    }

    const lines: Array<{ accountCode: string; accountName: string; costCentre: string; debitKes: number; creditKes: number }> = [];
    for (const d of deptTotals.values()) {
      lines.push(
        { accountCode: '6100', accountName: `Salaries & Allowances Expense (${d.dept})`, costCentre: d.costCentre, debitKes: d.gross, creditKes: 0 },
        { accountCode: '6110', accountName: `Employer NSSF Expense (${d.dept})`, costCentre: d.costCentre, debitKes: d.empNssf, creditKes: 0 },
        { accountCode: '6120', accountName: `Employer Housing Levy Expense (${d.dept})`, costCentre: d.costCentre, debitKes: d.empAhl, creditKes: 0 },
      );
    }
    lines.push(
      { accountCode: '2100', accountName: 'Net Salaries Payable (M-Pesa / Bank Clearing)', costCentre: 'BALANCE_SHEET', debitKes: 0, creditKes: totalNetPay },
      { accountCode: '2210', accountName: 'KRA PAYE Tax Payable', costCentre: 'BALANCE_SHEET', debitKes: 0, creditKes: totalPaye },
      { accountCode: '2220', accountName: 'NSSF Statutory Payable (Employee + Employer)', costCentre: 'BALANCE_SHEET', debitKes: 0, creditKes: totalEmployeeNssf + totalEmployerNssf },
      { accountCode: '2230', accountName: 'SHA / SHIF Contribution Payable', costCentre: 'BALANCE_SHEET', debitKes: 0, creditKes: totalShif },
      { accountCode: '2240', accountName: 'Affordable Housing Levy Payable (Employee + Employer)', costCentre: 'BALANCE_SHEET', debitKes: 0, creditKes: totalEmployeeAhl + totalEmployerAhl },
    );
    const totalDebits = lines.reduce((s, l) => s + l.debitKes, 0);
    const totalCredits = lines.reduce((s, l) => s + l.creditKes, 0);
    return { runId, period, configName: activeCfg.name, balanced: totalDebits === totalCredits, totalDebitsKes: totalDebits, totalCreditsKes: totalCredits, lines };
  }

  if (path === '/api/payroll/calculate') {
    return calcKenyaFallback(Number(parsedBody.grossSalary ?? 180000));
  }

  if (path.startsWith('/api/payroll/p9a/')) {
    const empId = path.replace('/api/payroll/p9a/', '');
    const emp = DEFAULT_EMPS.find(e => e.id === empId) ?? DEFAULT_EMPS[0]!;
    const empIdx = DEFAULT_EMPS.findIndex(e => e.id === emp.id);
    const grossByIdx = [360000, 210000, 275000, 145000, 290000, 125000, 345000, 113000, 245000, 95000];
    const monthly = calcKenyaFallback(grossByIdx[empIdx] ?? 180000);
    const activeCfg = DEFAULT_STATUTORY_CONFIGS.find(c => c.isActive) ?? DEFAULT_STATUTORY_CONFIGS[0]!;
    const months = fbYtdMonthNames().map(m => ({
      month: m,
      grossPay: monthly.grossPay,
      nssfContribution: monthly.totalNssf,
      shifContribution: monthly.sha,
      housingLevy: monthly.housingLevy,
      chargeablePay: monthly.taxablePay,
      taxCharged: monthly.payeBeforeRelief,
      personalRelief: monthly.personalRelief,
      payeDeducted: monthly.netPaye,
    }));
    return {
      formType: 'KRA Form P9A (Employee Tax Deduction Card)',
      taxYear: new Date().getFullYear(),
      employerName: 'Rekker Limited',
      employerPin: 'P051482910K',
      employeeName: `${emp.firstName} ${emp.lastName}`,
      employeePinMasked: 'DEM*****07',
      statutoryConfigName: activeCfg.name,
      months,
      totals: {
        grossPay: monthly.grossPay * months.length,
        nssf: monthly.totalNssf * months.length,
        shif: monthly.sha * months.length,
        housingLevy: monthly.housingLevy * months.length,
        taxablePay: monthly.taxablePay * months.length,
        payeDeducted: monthly.netPaye * months.length,
      },
    };
  }

  if (path === '/api/payroll/approve') {
    const target = FALLBACK_PAYROLL_RUNS.find(r => r.id === parsedBody.period || r.period === parsedBody.period) ?? FALLBACK_PAYROLL_RUNS[0]!;
    target.status = 'approved';
    target.approvedBy = 'David Kibet (hr_admin)';
    target.approvedAt = new Date().toISOString();
    return {
      message: `Payroll run ${target.period} approved and signed off for M-Pesa / bank disbursement.`,
      run: target,
    };
  }

  if (path.startsWith('/api/payroll/runs/') && path.endsWith('/disburse-mpesa')) {
    const runId = path.split('/')[4];
    const target = FALLBACK_PAYROLL_RUNS.find(r => r.id === runId) ?? FALLBACK_PAYROLL_RUNS[0]!;
    target.status = 'disbursed';
    return {
      runId: target.id,
      period: target.period,
      providerMode: 'SANDBOX_SIMULATION',
      totalEmployeesPaid: DEFAULT_EMPS.length,
      totalDisbursedKes: target.totalNet,
      results: [],
    };
  }

  if (path === '/api/payroll/anomalies') {
    const activeCfg = DEFAULT_STATUTORY_CONFIGS.find(c => c.isActive) ?? DEFAULT_STATUTORY_CONFIGS[0]!;
    const nssfCap =
      Math.round(activeCfg.nssf.tier1UpperLimitKes * activeCfg.nssf.rate) +
      Math.round(Math.max(0, activeCfg.nssf.tier2UpperLimitKes - activeCfg.nssf.tier1UpperLimitKes) * activeCfg.nssf.rate);
    return {
      auditedRun: FALLBACK_PAYROLL_RUNS[0]?.period ?? fbMonthLabel(0),
      statutorySchedule: activeCfg.name,
      anomalies: [
        { type: 'STATUTORY_CAP_CHECK', severity: 'low', description: `Verified employee NSSF deductions honor statutory cap of KES ${nssfCap.toLocaleString()}.`, status: 'passed' },
        { type: 'HOUSING_LEVY_CHECK', severity: 'low', description: `Affordable Housing Levy (${(activeCfg.housingLevy.employeeRate * 100).toFixed(1)}% + ${(activeCfg.housingLevy.employerRate * 100).toFixed(1)}%${activeCfg.housingLevy.deductibleFromTaxablePay ? ', tax-allowable' : ''}) verified.`, status: 'passed' },
        { type: 'SHIF_MINIMUM_CHECK', severity: 'low', description: `SHIF (${(activeCfg.shif.rate * 100).toFixed(2)}%, min KES ${activeCfg.shif.minimumKes}${activeCfg.shif.deductibleFromTaxablePay ? ', pre-PAYE deductible' : ''}) verified.`, status: 'passed' },
      ],
    };
  }

  if (path === '/api/recruitment/requisitions') {
    const items = [
      { id: 'req_01', title: 'Senior Formulation & Production Chemist', location: 'Nairobi Production Facility', status: 'published', minSalary: 180000, maxSalary: 240000, applicantsCount: 14, description: 'Lead automated formulation, KEBS GMP compliance, and filling line quality audits.' },
      { id: 'req_02', title: 'Regional Supply Chain Dispatch Coordinator', location: 'Nairobi Central Hub', status: 'published', minSalary: 130000, maxSalary: 170000, applicantsCount: 22, description: 'Coordinate distributor fulfillment logistics and fleet telemetry across Kenya.' },
    ];
    return { items, total: items.length };
  }

  if (path === '/api/recruitment/candidates') {
    const items = [
      { id: 'cand_01', requisitionId: 'req_01', jobTitle: 'Senior Formulation & Production Chemist', fullName: "Peter Ndung'u", stage: 'interview', experienceYears: 6, matchScore: 94, skillsSummary: 'PLC automation, formulation chemistry, KEBS GMP, ISO 22000' },
      { id: 'cand_02', requisitionId: 'req_02', jobTitle: 'Regional Supply Chain Dispatch Coordinator', fullName: 'Evans Kiprono', stage: 'screening', experienceYears: 4, matchScore: 88, skillsSummary: 'Fleet GPS dispatch, multi-county route monitoring' },
    ];
    return { items, total: items.length };
  }

  if (path === '/api/recruitment/interviews') {
    return {
      items: [
        { id: 'int_01', candidateName: "Peter Ndung'u", jobTitle: 'Senior Formulation & Production Chemist', interviewerName: 'Achieng Odhiambo', scheduledAt: fbDateTime(-5, '10:00:00'), mode: 'onsite', status: 'completed', overallRating: 4.5, feedbackSummary: 'Strong SCADA/PLC and formulation safety record.' },
      ],
      total: 1,
    };
  }

  if (path === '/api/recruitment/match') {
    return {
      rankings: [
        { candidateId: 'cand_01', fullName: "Peter Ndung'u", overallMatchPct: 94, semanticSkillsScorePct: 92, experienceAlignmentPct: 98, matchedJobCriteria: ['plc', 'formulation', 'iso', 'gmp'] },
        { candidateId: 'cand_02', fullName: 'Evans Kiprono', overallMatchPct: 68, semanticSkillsScorePct: 62, experienceAlignmentPct: 80, matchedJobCriteria: ['logistics'] },
      ],
    };
  }

  if (path === '/api/attendance' || path === '/api/attendance/records') {
    return {
      items: [
        { id: 'att_01', employeeName: 'Achieng Odhiambo', shift: 'Morning (06:00 - 14:00)', clockIn: '05:52', clockOut: '14:15', status: 'on_time', anomalyFlag: null },
        { id: 'att_02', employeeName: 'Mwangi Kariuki', shift: 'Morning (06:00 - 14:00)', clockIn: '05:58', clockOut: '16:30', status: 'overtime', anomalyFlag: null },
        { id: 'att_03', employeeName: 'Juma Omondi', shift: 'Day (08:30 - 17:00)', clockIn: '08:48', clockOut: null, status: 'late', anomalyFlag: 'Late arrival: 18 minutes past shift start' },
      ],
      total: 3,
    };
  }

  if (path === '/api/attendance/corrections') {
    return {
      items: [
        { id: 'corr_01', employeeName: 'Juma Omondi', date: fbDate(-2), requestedClockIn: '08:30', requestedClockOut: '17:05', reason: 'Gate biometric scanner delay at Nairobi Central Hub.', status: 'pending' },
      ],
      total: 1,
    };
  }

  if (path === '/api/attendance/anomalies') {
    return { anomalies: [{ employeeName: 'Juma Omondi', type: 'SHIFT_DEVIATION', explanation: 'Late arrival: 18 minutes past shift start' }] };
  }

  if (path === '/api/performance/goals') {
    return {
      items: [
        { id: 'goal_01', employeeName: 'Achieng Odhiambo', title: 'Achieve 99.8% Formulation Batch Consistency', description: 'Zero batch variations across Nairobi filling lines.', category: 'Quality', targetDate: '2026-06-30', progress: 85, status: 'in_progress' },
        { id: 'goal_02', employeeName: 'Juma Omondi', title: 'Reduce Transit Lead Times by 18%', description: 'Automated route dispatching.', category: 'Operational', targetDate: '2026-05-15', progress: 70, status: 'in_progress' },
      ],
      total: 2,
    };
  }

  if (path === '/api/learning/courses') {
    return {
      items: [
        { id: 'course_01', title: 'DOSHS Plant Safety, Chemical Handling & Filling Line Operations', category: 'Health & Safety', durationHours: 6, provider: 'DOSHS Accredited Academy', status: 'mandatory', enrolledCount: 10, completedCount: 9 },
        { id: 'course_02', title: 'KEBS Consumer Goods Batch Hygiene & Quality Standards', category: 'Quality & GMP', durationHours: 4, provider: 'KEBS Institute', status: 'mandatory', enrolledCount: 10, completedCount: 8 },
        { id: 'course_03', title: 'Kenya Data Protection Act 2019 Privacy', category: 'Legal & Compliance', durationHours: 3, provider: 'ODPC Portal', status: 'mandatory', enrolledCount: 10, completedCount: 10 },
      ],
      total: 3,
    };
  }

  if (path === '/api/documents') {
    return {
      items: [
        { id: 'doc-01', name: 'Executive Employment Agreement - Plant Operations.pdf', category: 'Contract', employeeName: 'Achieng Odhiambo', expiryDate: null, status: 'valid' },
        { id: 'doc-02', name: 'Fixed-Term Commercial Specialist Contract.pdf', category: 'Contract', employeeName: 'Brian Kiprotich', expiryDate: '2026-04-30', status: 'expiring_soon' },
        { id: 'doc-03', name: 'KRA P9 Certificate 2025.pdf', category: 'Tax & KRA', employeeName: 'David Kibet', expiryDate: '2026-12-31', status: 'valid' },
      ],
      total: 3,
    };
  }

  if (path === '/api/documents/expiring') {
    return { totalExpiring: 1, contracts: [{ documentId: 'doc-02', employee: 'Brian Kiprotich', expiryDate: '2026-04-30' }] };
  }

  if (path.startsWith('/api/documents/templates/employment-contract/')) {
    return { content: 'REPUBLIC OF KENYA - EMPLOYMENT ACT 2007 (§10 WRITTEN PARTICULARS)\nEmployer: Rekker Limited\nCompliance: Statutory PAYE, NSSF, SHIF & ODPC 2019 privacy governed.' };
  }

  if (path === '/api/ai/chat') {
    return {
      id: `resp_${Date.now()}`,
      agentRole: parsedBody.agentRole || 'supervisor',
      response: 'Processed via Rekker Static Fallback Agent Hub. Connect Express API server for full Python ML tool calling & persistent audit runs.',
      toolsCalled: ['static_fallback_snapshot'],
      provider: 'Rekker Browser Fallback',
      model: 'offline-resilient-v2',
      latencyMs: 12,
    };
  }

  if (path === '/api/ai/telemetry') {
    return {
      totalRuns: 4,
      totalPromptTokens: 1240,
      totalCompletionTokens: 890,
      totalEstimatedCostUsd: 0.00072,
      averageLatencyMs: 142,
      openAiConfigured: false,
      recentRuns: [],
    };
  }

  if (path === '/api/ai/approvals') {
    return { items: [], total: 0 };
  }

  if (path === '/api/ai/agents') {
    return {
      total: 11,
      agents: [
        { id: 'supervisor', name: 'Rekker AI Supervisor' },
        { id: 'copilot', name: 'HR Copilot Agent' },
        { id: 'recruitment', name: 'Recruitment Intelligence Agent' },
        { id: 'onboarding', name: 'Onboarding Agent' },
        { id: 'payroll', name: 'Payroll Intelligence Agent' },
        { id: 'attendance', name: 'Attendance Intelligence Agent' },
        { id: 'performance', name: 'Performance Intelligence Agent' },
        { id: 'retention', name: 'Employee Retention Agent' },
        { id: 'learning', name: 'Learning & Development Agent' },
        { id: 'compliance', name: 'Compliance Monitoring Agent' },
        { id: 'executive', name: 'Executive Intelligence Agent' },
      ],
    };
  }

  if (path === '/api/readyz') {
    return {
      status: 'static_preview',
      authMode: 'demo',
      environment: 'browser_static_preview',
      critical: {
        configuration: 'static_preview',
        database: 'unavailable_in_static_preview',
        encryption: 'unavailable_in_static_preview',
      },
      optionalDependencies: {
        mlService: 'unavailable',
        openAiLlm: 'awaiting_credentials',
        mpesaDaraja: 'awaiting_credentials',
      },
      timestamp: new Date().toISOString(),
    };
  }

  if (path === '/api/admin/diagnostics') {
    return {
      checkedAt: new Date().toISOString(),
      startedAt: new Date().toISOString(),
      correlationId: 'static-preview',
      application: {
        name: 'Rekker PeopleOS (Static Preview Mode)',
        version: '0.1.0',
        nodeVersion: 'browser',
        uptimeSeconds: 0,
        environment: 'static_preview',
        isProduction: false,
      },
      subsystems: [
        { id: 'api_server', name: 'Express 5 Core API & Correlation Layer', status: 'Disconnected (Browser Static Mode)', healthy: false, detail: 'Backend API unreachable; displaying static preview fixtures.' },
        { id: 'postgresql_db', name: 'PostgreSQL & Drizzle ORM', status: 'Unavailable', healthy: false, latencyMs: null, detail: 'No database connection in browser static preview.' },
        { id: 'authentication', name: 'Identity & Access Control', status: 'Demo Mode (Browser Preview)', healthy: false, detail: 'Connect backend API and Clerk credentials for verified sessions.' },
      ],
      integrations: [
        { id: 'clerk', provider: 'Clerk Auth', purpose: 'Enterprise SSO & MFA', owningModule: 'Authentication', environment: 'static_preview', credentialConfigured: false, connectivityState: 'Awaiting Credentials', setupNote: 'Deploy Express API with Clerk keys.' },
        { id: 'mpesa_daraja', provider: 'Safaricom Daraja B2C', purpose: 'Approved Kenya payroll salary disbursement', owningModule: 'Payroll', environment: 'sandbox', credentialConfigured: false, connectivityState: 'Awaiting Credentials', setupNote: 'Configure MPESA_* environment variables on API server.' },
        { id: 'rekker_external_web', provider: 'rekker.co.ke & shop.rekker.co.ke', purpose: 'Launched corporate website & e-commerce storefront', owningModule: 'External Boundary', environment: 'production', credentialConfigured: false, connectivityState: 'Linked Externally (Not Duplicated)', setupNote: 'Authoritative externally.' },
      ],
      configWarnings: ['Running in static browser preview fallback because backend API server is unreachable.'],
      configErrors: [],
    };
  }

  if (path === '/api/peopleos/me') {
    const me = DEFAULT_EMPS[0]!;
    return {
      linked: true,
      userId: 'static-preview-user',
      organizationId: 'rekker-demo',
      role: 'employee',
      notice: null,
      employee: me,
      manager: DEFAULT_EMPS[1] ?? null,
      department: DEFAULT_DEPTS.find(d => d.id === me.departmentId) ?? null,
      completeness: { score: 85, missingRequired: [], section10Ready: true },
      onboardingTasks: [],
      assets: [],
      correctionRequests: [],
      privacyRequests: [],
      leaveBalances: [],
      recentAttendance: [],
    };
  }

  if (path === '/api/peopleos/manager/workspace') {
    return {
      managerEmployee: DEFAULT_EMPS[1] ?? DEFAULT_EMPS[0]!,
      directReports: DEFAULT_EMPS.slice(2, 6),
      pendingLeaveRequests: [],
      pendingCorrections: [],
      pendingOnboardingTasks: [],
    };
  }

  if (path.startsWith('/api/peopleos/org-chart')) {
    return {
      view: 'company',
      asOf: null,
      historicalGapNotice: null,
      integrityAlerts: [],
      departments: DEFAULT_DEPTS,
      nodes: DEFAULT_EMPS.map(e => ({
        id: e.id,
        employeeNumber: e.employeeNumber,
        name: `${e.firstName} ${e.lastName}`,
        jobTitle: e.jobTitle,
        departmentId: e.departmentId,
        departmentName: e.departmentName,
        managerId: e.managerId ?? null,
        location: e.location,
        status: e.status,
        employmentType: e.employmentType,
        directReportCount: DEFAULT_EMPS.filter(r => r.managerId === e.id).length,
      })),
    };
  }

  if (path === '/api/peopleos/positions') {
    return {
      summary: {
        totalApprovedPositions: DEFAULT_DEPTS.reduce((a, d) => a + d.budgetedPositions, 0),
        occupiedPositions: DEFAULT_EMPS.length,
        openVacancies: Math.max(0, DEFAULT_DEPTS.reduce((a, d) => a + d.budgetedPositions, 0) - DEFAULT_EMPS.length),
        activeHeadcount: DEFAULT_EMPS.filter(e => e.status === 'active').length,
      },
      items: DEFAULT_EMPS.map((e, idx) => ({
        id: `pos-${idx + 1}`,
        positionCode: `POS-${100 + idx}`,
        title: e.jobTitle,
        departmentId: e.departmentId,
        departmentName: e.departmentName,
        location: e.location,
        employmentType: e.employmentType,
        status: 'occupied',
        headcountBudget: 1,
        incumbentEmployeeId: e.id,
        incumbentName: `${e.firstName} ${e.lastName}`,
      })),
    };
  }

  if (path === '/api/peopleos/analytics/workforce' || path === '/api/peopleos/analytics/lifecycle' || path === '/api/peopleos/analytics/data-quality') {
    return {
      generatedAt: new Date().toISOString(),
      privacySuppressionApplied: false,
      smallGroupThreshold: 3,
      historicalGapNotice: 'Static preview mode summarizes live fixtures without historical assignment snapshots.',
      definitions: {
        activeHeadcount: 'Employees in active, on_leave, or probation statuses.',
        section10Completeness: 'Percentage of Kenyan Employment Act §10 required particulars populated.',
      },
      totals: {
        activeHeadcount: DEFAULT_EMPS.filter(e => e.status === 'active').length,
        totalEmployees: DEFAULT_EMPS.length,
        departments: DEFAULT_DEPTS.length,
        avgCompletenessScore: 86,
        section10ReadyCount: DEFAULT_EMPS.length,
      },
      byDepartment: DEFAULT_DEPTS.map(d => ({
        departmentId: d.id,
        departmentName: d.name,
        headcount: DEFAULT_EMPS.filter(e => e.departmentId === d.id).length,
        budgetedPositions: d.budgetedPositions,
      })),
    };
  }

  if (path === '/api/peopleos/compliance/kenya-readiness') {
    return {
      dateResearched: '2026-11-12',
      requiresHrLegalReview: true,
      disclaimer: 'Informational readiness tracking only. Does not constitute legal advice; consult qualified Kenyan legal counsel.',
      section10Summary: { totalEmployees: DEFAULT_EMPS.length, compliantCount: DEFAULT_EMPS.length, approachingDeadlineCount: 0 },
      privacyQueueCount: 0,
      legalMetadata: [
        { code: 'EMPLOYMENT_ACT_S10', title: 'Written Particulars of Employment', statute: 'Employment Act Cap 226 §10', dateResearched: '2026-11-12', summary: 'Issue written employment particulars within 2 months of start.', requiresHrLegalReview: true },
        { code: 'EMPLOYMENT_ACT_S28', title: 'Annual Leave Statutory Reference', statute: 'Employment Act Cap 226 §28', dateResearched: '2026-11-12', summary: '21 working days reference; organization policies are never pre-seeded.', requiresHrLegalReview: true },
        { code: 'EMPLOYMENT_ACT_S42', title: 'Probationary Contracts & Extensions', statute: 'Employment Act Cap 226 §42', dateResearched: '2026-11-12', summary: 'Max 1 extension with employee agreement; human review required.', requiresHrLegalReview: true },
        { code: 'DPA_2019', title: 'ODPC Data Subject Rights SLA', statute: 'Data Protection Act 2019 & Regs 2021', dateResearched: '2026-11-12', summary: '7-day access & 14-day rectification/erasure SLAs with retention checks.', requiresHrLegalReview: true },
      ],
    };
  }

  if (path === '/api/leave/holidays') {
    if (method === 'POST') {
      const date = String(parsedBody.date ?? '').trim();
      const name = String(parsedBody.name ?? '').trim();
      if (date && name) {
        const idx = FALLBACK_KENYA_HOLIDAYS.findIndex((h) => h.date === date);
        const rec = {
          date,
          name,
          sourceNote: typeof parsedBody.sourceNote === 'string' ? parsedBody.sourceNote : undefined,
        };
        if (idx >= 0) FALLBACK_KENYA_HOLIDAYS[idx] = rec;
        else FALLBACK_KENYA_HOLIDAYS.push(rec);
        FALLBACK_KENYA_HOLIDAYS.sort((a, b) => a.date.localeCompare(b.date));
      }
      return { holidays: FALLBACK_KENYA_HOLIDAYS, total: FALLBACK_KENYA_HOLIDAYS.length };
    }
    return {
      holidays: FALLBACK_KENYA_HOLIDAYS,
      total: FALLBACK_KENYA_HOLIDAYS.length,
      editableNote: 'Pre-seeded with statutory Kenya public holidays; HR admins should review variable gazetted holidays (e.g. Eid) annually.',
    };
  }

  if (path.startsWith('/api/leave/holidays/') && method === 'DELETE') {
    const date = path.replace('/api/leave/holidays/', '');
    const idx = FALLBACK_KENYA_HOLIDAYS.findIndex((h) => h.date === date);
    if (idx >= 0) FALLBACK_KENYA_HOLIDAYS.splice(idx, 1);
    return { holidays: FALLBACK_KENYA_HOLIDAYS, total: FALLBACK_KENYA_HOLIDAYS.length };
  }

  if (path === '/api/peopleos/work-calendars') {
    return {
      orgTimezone: 'Africa/Nairobi',
      items: [
        {
          id: 'cal-default',
          name: 'Nairobi HQ Standard (Mon-Fri)',
          timezone: 'Africa/Nairobi',
          workdays: [1, 2, 3, 4, 5],
          holidays: FALLBACK_KENYA_HOLIDAYS,
          isDefault: true,
        },
      ],
    };
  }

  if (path === '/api/onboarding/templates' || path === '/api/onboarding/probation-and-contracts') {
    return { items: [], templates: [], probationReviews: [], contractReminders: [] };
  }

  if (path === '/api/leave/department-coverage') {
    const items = DEFAULT_DEPTS.map((d) => {
      const deptEmps = DEFAULT_EMPS.filter((e) => e.departmentId === d.id);
      const onLeaveCount = deptEmps.filter((e) => e.status === 'on_leave').length;
      const availableCount = Math.max(0, deptEmps.length - onLeaveCount);
      return {
        departmentId: d.id,
        departmentName: d.name,
        activeCount: deptEmps.length,
        availableCount,
        onLeaveCount,
      };
    });
    return { items };
  }

  if (path === '/api/settings') {
    return {
      organizationId: 'rekker-demo',
      organizationName: 'Rekker Limited',
      defaultTimezone: 'Africa/Nairobi',
      workingDaysJson: '[1,2,3,4,5]',
      holidayCountry: 'KE',
      auditRetentionDays: 2555,
    };
  }

  if (path === '/api/leave/work-schedules') {
    return {
      items: [
        { id: 'ws-default-ke-5day', code: 'KE_STANDARD_5D', name: 'Nairobi Standard (Mon-Fri, 08:00-17:00)', hoursPerDay: 8, isDefault: true },
      ],
    };
  }

  if (path.startsWith('/api/leave/public-holidays/')) {
    const year = path.split('/').pop() || String(new Date().getUTCFullYear());
    return {
      year: Number(year),
      items: [
        { id: 'hol-ke-0101', holidayDate: `${year}-01-01`, name: "New Year's Day", holidayType: 'gazetted' },
        { id: 'hol-ke-0501', holidayDate: `${year}-05-01`, name: 'Labour Day', holidayType: 'gazetted' },
        { id: 'hol-ke-0601', holidayDate: `${year}-06-01`, name: 'Madaraka Day', holidayType: 'gazetted' },
        { id: 'hol-ke-1010', holidayDate: `${year}-10-10`, name: 'Mazingira Day', holidayType: 'gazetted' },
        { id: 'hol-ke-1020', holidayDate: `${year}-10-20`, name: 'Mashujaa Day', holidayType: 'gazetted' },
        { id: 'hol-ke-1212', holidayDate: `${year}-12-12`, name: 'Jamhuri Day', holidayType: 'gazetted' },
      ],
    };
  }

  if (path === '/api/ml/models') {
    const models = [
      { id: 'mod_attrition', taskType: 'attrition', name: 'Employee Attrition Predictor', algorithm: 'XGBClassifier (Gradient Boosted Trees)', activeVersionId: '1.2.0', status: 'awaiting_evaluation', latestMetrics: {}, dataProvenance: 'not_yet_evaluated' },
      { id: 'mod_workforce_forecast', taskType: 'workforce_forecast', name: 'Workforce Demand Forecaster', algorithm: 'Scikit-learn Ridge Regression', activeVersionId: '1.2.0', status: 'awaiting_evaluation', latestMetrics: {}, dataProvenance: 'not_yet_evaluated' },
      { id: 'mod_candidate_match', taskType: 'candidate_match', name: 'Candidate-Job Semantic Matcher', algorithm: 'TF-IDF Vectorizer + Cosine Similarity', activeVersionId: '1.2.0', status: 'awaiting_evaluation', latestMetrics: {}, dataProvenance: 'not_yet_evaluated' },
      { id: 'mod_payroll_anomalies', taskType: 'payroll_anomalies', name: 'Payroll Anomaly Detector', algorithm: 'IsolationForest + Robust MAD Z-Score', activeVersionId: '1.2.0', status: 'awaiting_evaluation', latestMetrics: {}, dataProvenance: 'not_yet_evaluated' },
      { id: 'mod_attendance_anomalies', taskType: 'attendance_anomalies', name: 'Attendance Anomaly Detector', algorithm: 'IsolationForest + Duplicate Event Rule', activeVersionId: '1.2.0', status: 'awaiting_evaluation', latestMetrics: {}, dataProvenance: 'not_yet_evaluated' },
      { id: 'mod_skills_gap', taskType: 'skills_gap', name: 'Competency Skills-Gap Matrix', algorithm: 'Rule-Based Competency Vector Matching', activeVersionId: '1.2.0', status: 'awaiting_evaluation', latestMetrics: {}, dataProvenance: 'not_yet_evaluated' },
      { id: 'mod_sentiment', taskType: 'sentiment', name: 'Employee Sentiment & Burnout NLP', algorithm: 'TF-IDF + LogisticRegression Classifier', activeVersionId: '1.2.0', status: 'awaiting_evaluation', latestMetrics: {}, dataProvenance: 'not_yet_evaluated' },
      { id: 'mod_performance_trends', taskType: 'performance_trends', name: 'Performance OKR Momentum Analyzer', algorithm: 'Statistical Z-Score & Distribution Quartiles', activeVersionId: '1.2.0', status: 'awaiting_evaluation', latestMetrics: {}, dataProvenance: 'not_yet_evaluated' },
    ];
    return { models, count: models.length, registryVersion: '1.2.0' };
  }

  if (path.startsWith('/api/ml/models/') && path.endsWith('/approve') && method === 'POST') {
    const taskType = path.split('/')[4] ?? 'attrition';
    return {
      success: true,
      model: { id: `mod_${taskType}`, taskType, status: 'approved', approvedAt: new Date().toISOString() },
    };
  }

  if (path.startsWith('/api/ml/predict/') && method === 'POST') {
    const taskType = path.replace('/api/ml/predict/', '');
    if (taskType === 'attrition') {
      return {
        taskType,
        status: 'completed',
        analyticsMode: 'STATIC_VERCEL_FALLBACK_DEMO',
        dataProvenance: 'static_browser_fallback',
        evaluationMetrics: { cvRocAuc: 0.84, cvF1Score: 0.78 },
        predictions: DEFAULT_EMPS.slice(0, 6).map((emp, idx) => ({
          employeeId: emp.id,
          employeeName: `${emp.firstName} ${emp.lastName}`,
          attritionProbability: Number((0.14 + idx * 0.08).toFixed(2)),
          riskTier: idx >= 4 ? 'high' : idx >= 2 ? 'medium' : 'low',
          confidenceInterval: [0.08 + idx * 0.06, 0.22 + idx * 0.09],
          topDrivers: [
            { feature: emp.employmentType === 'contract' ? 'Contract Expiry Horizon' : 'Tenure Stability', direction: emp.employmentType === 'contract' ? 'increases_risk' : 'decreases_risk', impact: 0.14 },
          ],
        })),
      };
    }
    if (taskType === 'workforce_forecast') {
      return {
        taskType,
        status: 'completed',
        analyticsMode: 'STATIC_VERCEL_FALLBACK_DEMO',
        dataProvenance: 'static_browser_fallback',
        evaluationMetrics: { inSampleMae: 0.42, budgetedTotal: DEFAULT_DEPTS.reduce((s, d) => s + d.budgetedPositions, 0) },
        forecast: [
          { label: fbShortMonth(1), projectedHeadcount: DEFAULT_EMPS.length + 1, lowerBound95: DEFAULT_EMPS.length, upperBound95: DEFAULT_EMPS.length + 2 },
          { label: fbShortMonth(2), projectedHeadcount: DEFAULT_EMPS.length + 2, lowerBound95: DEFAULT_EMPS.length, upperBound95: DEFAULT_EMPS.length + 4 },
          { label: fbShortMonth(3), projectedHeadcount: DEFAULT_EMPS.length + 3, lowerBound95: DEFAULT_EMPS.length + 1, upperBound95: DEFAULT_EMPS.length + 5 },
        ],
      };
    }
    if (taskType === 'sentiment') {
      return {
        taskType,
        status: 'completed',
        analyticsMode: 'STATIC_VERCEL_FALLBACK_DEMO',
        dataProvenance: 'static_browser_fallback',
        averagePolarity: 0.64,
        atRiskCount: 1,
        entries: [
          { id: 'sent-1', author: 'Formulation Team Pulse', sentiment: 'positive', excerpt: 'Clear batch shift handovers and safety briefings.', polarityScore: 0.78, burnoutSignalPct: 12 },
          { id: 'sent-2', author: 'Fleet Dispatch Pulse', sentiment: 'at_risk', excerpt: 'High peak-week delivery volume requesting relief driver rotation.', polarityScore: -0.24, burnoutSignalPct: 68 },
        ],
      };
    }
    if (taskType === 'skills_gap') {
      return {
        taskType,
        status: 'completed',
        analyticsMode: 'STATIC_VERCEL_FALLBACK_DEMO',
        dataProvenance: 'static_browser_fallback',
        organizationSkillReadinessPct: 84,
        employeeGaps: DEFAULT_EMPS.slice(0, 4).map((e, i) => ({
          employeeId: e.id,
          employeeName: `${e.firstName} ${e.lastName}`,
          departmentName: e.departmentName,
          coveragePct: 78 + i * 5,
          missingSkills: i === 0 ? ['ISO 22716 GMP Refresher'] : [],
          recommendedTraining: ['DOSHS & GMP Quality Standards'],
        })),
      };
    }
    return {
      taskType,
      status: 'completed',
      analyticsMode: 'STATIC_VERCEL_FALLBACK_DEMO',
      dataProvenance: 'static_browser_fallback',
      anomalies: [],
    };
  }

  if (path === '/api/ml/audit') {
    return { audits: [], count: 0 };
  }

  if (path.startsWith('/api/ml/')) {
    return {
      engine: 'Static Browser Fallback (Connect API Server + Python ML Engine for live XGBoost / Scikit-learn inference)',
      generatedAt: new Date().toISOString(),
      analyticsMode: 'STATIC_VERCEL_FALLBACK_DEMO',
      disclaimer: 'Browser-only static fallback mode active; connect the Express + Python ML service for live trained model execution.',
      models: {
        attrition: { taskType: 'attrition', algorithm: 'XGBClassifier', evaluationMetrics: null, status: 'awaiting_run' },
        workforce_forecast: { taskType: 'workforce_forecast', algorithm: 'Ridge Regression', evaluationMetrics: null, status: 'awaiting_run' },
        sentiment: { taskType: 'sentiment', algorithm: 'TF-IDF LogisticRegression', evaluationMetrics: null, status: 'awaiting_run' },
        skills_gap: { taskType: 'skills_gap', algorithm: 'Rule-Based Competency Matching', evaluationMetrics: null, status: 'awaiting_run' },
        payroll_anomalies: { taskType: 'payroll_anomalies', algorithm: 'IsolationForest', evaluationMetrics: null, status: 'awaiting_run' },
        attendance_anomalies: { taskType: 'attendance_anomalies', algorithm: 'IsolationForest', evaluationMetrics: null, status: 'awaiting_run' },
      },
    };
  }

  if (path === '/api/leave/calendar' || path === '/api/leave-calendar') {
    const monthParam = searchParams.get('month');
    const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : fbYearMonth(0);
    const [yrStr, moStr] = month.split('-');
    const yr = Number(yrStr);
    const mo = Number(moStr);
    const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    const start = `${month}-01`;
    const end = `${month}-${String(lastDay).padStart(2, '0')}`;
    const deptFilter = searchParams.get('departmentId') || '';
    const statusFilter = searchParams.get('status') || '';
    const viewMode = searchParams.get('viewMode') === 'team' ? 'team' : 'org';

    const entries = DEFAULT_LEAVES
      .filter((l) => l.status !== 'cancelled' && l.startDate <= end && l.endDate >= start)
      .filter((l) => !statusFilter || l.status === statusFilter)
      .map((l) => {
        const emp = DEFAULT_EMPS.find((e) => e.id === l.employeeId);
        const pol = DEFAULT_LEAVE_POLICIES.find((p) => p.code === l.leaveType);
        return {
          id: l.id,
          employeeId: l.employeeId,
          employeeNumber: emp?.employeeNumber ?? 'REK-0000',
          employeeName: l.employeeName,
          departmentId: emp?.departmentId ?? '',
          departmentName: emp?.departmentName ?? 'Operations',
          jobTitle: emp?.jobTitle ?? 'Staff',
          location: emp?.location ?? 'Nairobi',
          leaveType: l.leaveType,
          leaveTypeName: pol?.name ?? l.leaveType,
          displayType: pol?.name ?? l.leaveType,
          startDate: l.startDate,
          endDate: l.endDate,
          halfDay: 'none' as const,
          days: l.days,
          status: l.status,
          reason: l.reason,
          isOwn: false,
          submittedAt: l.submittedAt,
        };
      })
      .filter((e) => !deptFilter || e.departmentId === deptFilter);

    const holidays = FALLBACK_KENYA_HOLIDAYS.filter((h) => h.date >= start && h.date <= end);
    const distinctEmployees = new Set(entries.map((e) => e.employeeId)).size;

    return {
      period: { month, startDate: start, endDate: end, start, end },
      workCalendar: {
        id: 'cal-default',
        name: 'Nairobi HQ Standard (Mon-Fri)',
        timezone: 'Africa/Nairobi',
        workdays: [1, 2, 3, 4, 5],
        weekendDays: [0, 6],
        shiftStartTime: '08:00',
        shiftEndTime: '17:00',
      },
      holidays,
      entries,
      summary: {
        totalEntries: entries.length,
        approvedCount: entries.filter((e) => e.status === 'approved').length,
        pendingCount: entries.filter((e) => e.status === 'pending').length,
        holidaysCount: holidays.length,
        totalEmployeesOnLeave: distinctEmployees,
      },
      viewMode,
    };
  }

  if (path === '/api/leave/ledger') {
    const empFilter = searchParams.get('employeeId') || '';
    const yrParam = searchParams.get('leaveYear');
    const yrFilter = yrParam && /^\d{4}$/.test(yrParam) ? Number(yrParam) : null;
    const limit = Math.max(1, Math.min(500, Number(searchParams.get('limit') || 100)));
    const filtered = FALLBACK_LEAVE_LEDGER
      .filter((entry) => (!empFilter || entry.employeeId === empFilter) && (!yrFilter || entry.leaveYear === yrFilter))
      .slice(0, limit);
    return { items: filtered, total: filtered.length };
  }

  if (path === '/api/leave/ledger/adjust' && method === 'POST') {
    const entry: FallbackLeaveLedgerEntry = {
      id: `led-${Date.now()}`,
      employeeId: String(parsedBody.employeeId ?? DEFAULT_EMPS[0]!.id),
      leaveTypeCode: String(parsedBody.leaveTypeCode ?? 'annual'),
      leaveYear: Number(parsedBody.leaveYear ?? new Date().getUTCFullYear()),
      entryType: String(parsedBody.entryType ?? 'adjustment'),
      daysHundredths: Math.round(Number(parsedBody.deltaDays ?? 0) * 100),
      reason: String(parsedBody.reason ?? 'HR ledger adjustment'),
      createdAt: new Date().toISOString(),
    };
    FALLBACK_LEAVE_LEDGER.unshift(entry);
    return entry;
  }

  if (path === '/api/leave/statutory-reference') {
    const floors: Record<string, number> = { annual: 21, maternity: 90, paternity: 14, sick: 14 };
    return {
      jurisdiction: 'Kenya',
      primaryStatute: 'Employment Act 2007 (Cap 226)',
      sourceUrl: 'https://new.kenyalaw.org/akn/ke/act/2007/11/eng%402024-04-26',
      requiresLegalReviewOnAmendments: true,
      statutoryMinimums: [
        { code: 'annual', section: 's.28(1)(a)', minimumDays: 21, unit: 'working_days', note: 'Not less than 21 working days of leave with full pay after every 12 consecutive months of service.' },
        { code: 'maternity', section: 's.29(1)', minimumDays: 90, unit: 'calendar_days', note: '3 months maternity leave with full pay.' },
        { code: 'paternity', section: 's.29(8)', minimumDays: 14, unit: 'calendar_days', note: '2 weeks paternity leave with full pay.' },
        { code: 'sick', section: 's.30(1)', minimumDays: 14, unit: 'calendar_days', note: 'After 2 consecutive months of service: minimum 7 days full pay plus 7 days half pay per 12-month period.', requiresLegalReview: true },
      ],
      configuredPolicyChecks: DEFAULT_LEAVE_POLICIES.map((p) => {
        const floor = floors[p.code];
        const compliant = floor === undefined || p.entitlementDays >= floor;
        return {
          policyId: p.id,
          code: p.code,
          name: p.name,
          entitlementDays: p.entitlementDays,
          compliant,
          warningCode: compliant ? null : 'BELOW_KENYA_STATUTORY_MINIMUM',
          message: compliant ? null : `${p.name} (${p.entitlementDays}d) is below Kenyan statutory floor (${floor}d).`,
        };
      }),
    };
  }

  if (path === '/api/leave/requests/preview' && method === 'POST') {
    const employeeId = String(parsedBody.employeeId ?? '');
    const leaveType = String(parsedBody.leaveType ?? 'annual');
    const startDate = String(parsedBody.startDate ?? fbDate(1));
    const endDate = String(parsedBody.endDate ?? startDate);
    const halfDay = String(parsedBody.halfDay ?? 'none');
    const holidayDates = new Map(FALLBACK_KENYA_HOLIDAYS.map((h) => [h.date, h.name]));

    let calendarDays = 0;
    let workingDaysRaw = 0;
    const excludedHolidays: Array<{ date: string; name: string }> = [];
    const cur = new Date(`${startDate}T00:00:00Z`);
    const fin = new Date(`${endDate}T00:00:00Z`);
    while (cur <= fin && calendarDays <= 366) {
      calendarDays += 1;
      const iso = cur.toISOString().slice(0, 10);
      const day = cur.getUTCDay();
      if (day !== 0 && day !== 6) {
        const hName = holidayDates.get(iso);
        if (hName) {
          excludedHolidays.push({ date: iso, name: hName });
        } else {
          workingDaysRaw += 1;
        }
      }
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    const effectiveWorkingDays =
      halfDay !== 'none' && calendarDays === 1 && workingDaysRaw >= 1 ? 0.5 : workingDaysRaw;

    const overlappingRequests = DEFAULT_LEAVES
      .filter((r) => r.employeeId === employeeId && (r.status === 'pending' || r.status === 'approved') && r.startDate <= endDate && r.endDate >= startDate)
      .map((r) => ({ id: r.id, startDate: r.startDate, endDate: r.endDate, status: r.status }));

    const targetEmp = DEFAULT_EMPS.find((e) => e.id === employeeId) ?? null;
    const sameDeptIds = new Set(
      targetEmp ? DEFAULT_EMPS.filter((e) => e.departmentId === targetEmp.departmentId && e.id !== targetEmp.id).map((e) => e.id) : [],
    );
    const departmentConflicts = DEFAULT_LEAVES
      .filter((r) => sameDeptIds.has(r.employeeId) && (r.status === 'pending' || r.status === 'approved') && r.startDate <= endDate && r.endDate >= startDate)
      .map((r) => ({
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        leaveType: r.leaveType,
        startDate: r.startDate,
        endDate: r.endDate,
        status: r.status,
      }));
    const deptHeadcount = sameDeptIds.size + (targetEmp ? 1 : 0);
    const projectedCoveragePct = deptHeadcount > 0
      ? Math.max(0, Math.round(((deptHeadcount - (departmentConflicts.length + (effectiveWorkingDays > 0 ? 1 : 0))) / deptHeadcount) * 100))
      : 100;

    const pol = DEFAULT_LEAVE_POLICIES.find((p) => p.code === leaveType) ?? null;
    const accrued = pol ? (pol.accrualMethod === 'monthly' ? Math.floor((pol.entitlementDays * (new Date().getUTCMonth() + 1)) / 12) : pol.entitlementDays) : 0;
    const usedOrPending = DEFAULT_LEAVES
      .filter((r) => r.employeeId === employeeId && r.leaveType === leaveType && (r.status === 'pending' || r.status === 'approved'))
      .reduce((s, r) => s + r.days, 0);
    const remainingBefore = accrued - usedOrPending;
    const remainingAfter = remainingBefore - effectiveWorkingDays;
    const ok = Boolean(pol) && (leaveType === 'unpaid' || remainingBefore >= effectiveWorkingDays) && overlappingRequests.length === 0;

    return {
      employeeId,
      leaveType,
      startDate,
      endDate,
      halfDay,
      calendarDays,
      effectiveWorkingDays,
      workingDays: effectiveWorkingDays,
      excludedHolidays,
      excludedHolidayCount: excludedHolidays.length,
      hasOverlap: overlappingRequests.length > 0,
      overlapsSelf: overlappingRequests.length > 0,
      overlappingRequests,
      departmentConflicts,
      projectedCoveragePct,
      minimumCoverWarning: projectedCoveragePct < 70 || departmentConflicts.length > 0
        ? `Team coverage drops to ${projectedCoveragePct}% with ${departmentConflicts.length} overlapping department request(s).`
        : null,
      balanceSummary: {
        policyConfigured: Boolean(pol),
        entitlementDays: pol?.entitlementDays ?? 0,
        accruedDays: accrued,
        usedAndPendingDays: usedOrPending,
        remainingBeforeRequest: remainingBefore,
        remainingAfterRequest: remainingAfter,
      },
      recommendation: {
        outcome: overlappingRequests.length > 0 ? 'overlap_detected' : !pol ? 'policy_violation' : ok ? 'recommend' : 'insufficient_balance',
        recommended: ok,
        advisoryOnly: true,
        explanation: overlappingRequests.length > 0
          ? 'Requested dates overlap an existing active/pending leave request.'
          : ok
            ? `Recommended: ${remainingBefore} day(s) available for ${effectiveWorkingDays} working day(s).`
            : `Insufficient balance (${Math.max(0, remainingBefore)} day(s) available vs ${effectiveWorkingDays} requested).`,
        warnings: excludedHolidays.length > 0 ? [`Excluded ${excludedHolidays.length} gazetted Kenyan public holiday(s).`] : [],
        policyReferences: [],
        factors: [
          { check: 'Working Days', status: 'pass', detail: `${effectiveWorkingDays} working day(s)` },
          { check: 'Leave Balance', status: ok ? 'pass' : 'fail', detail: `${Math.max(0, remainingBefore)} day(s) available` },
        ],
      },
    };
  }

  if (path === '/api/auth/permissions') {
    const permissions = [
      'employees.read',
      'employees.read.sensitive',
      'employees.write',
      'leave.read',
      'leave.approve',
      'payroll.read',
      'payroll.prepare',
      'payroll.verify_statutory',
      'metrics.read',
      'brands.read',
      'brands.write',
      'osh.read',
      'osh.write',
      'audit.read',
      'audit.verify',
      'settings.write',
    ];
    const me = DEFAULT_EMPS.find((e) => e.id === '10000000-0000-4000-8000-000000000007') ?? DEFAULT_EMPS[0]!;
    return {
      userId: 'user_demo_admin_01',
      role: 'hr_admin',
      defaultScope: 'organization',
      permissions,
      sodConflicts: [],
      linkedEmployee: {
        id: me.id,
        employeeNumber: me.employeeNumber,
        fullName: `${me.firstName} ${me.lastName}`,
        departmentName: me.departmentName,
        jobTitle: me.jobTitle,
      },
      mfaVerified: false,
      authProvider: 'demo_sandbox',
      delegationsGranted: FALLBACK_DELEGATIONS.filter((d) => d.fromUserId === 'user_demo_admin_01'),
      delegationsReceived: FALLBACK_DELEGATIONS.filter((d) => d.toUserId === 'user_demo_admin_01'),
    };
  }

  if (path === '/api/me/delegations') {
    if (method === 'POST') {
      const rec: FallbackDelegationRecord = {
        id: `del-${Date.now()}`,
        fromUserId: 'user_demo_admin_01',
        fromDisplayName: 'David Kibet',
        toUserId: String(parsedBody.toUserId ?? 'user_demo_manager_01'),
        toDisplayName: String(parsedBody.toDisplayName ?? 'Achieng Odhiambo'),
        scope: String(parsedBody.scope ?? 'leave.approve'),
        reason: String(parsedBody.reason ?? 'Scheduled acting cover'),
        startsAt: String(parsedBody.startsAt ?? fbDate(0)),
        endsAt: String(parsedBody.endsAt ?? fbDate(7)),
        status: 'active',
      };
      FALLBACK_DELEGATIONS.unshift(rec);
      return rec;
    }
    return {
      granted: FALLBACK_DELEGATIONS.filter((d) => d.fromUserId === 'user_demo_admin_01'),
      received: FALLBACK_DELEGATIONS.filter((d) => d.toUserId === 'user_demo_admin_01'),
      all: FALLBACK_DELEGATIONS,
    };
  }

  if (path.startsWith('/api/me/delegations/') && path.endsWith('/revoke') && method === 'POST') {
    const delId = path.split('/')[4];
    const target = FALLBACK_DELEGATIONS.find((d) => d.id === delId);
    if (target) target.status = 'revoked';
    return target ?? { ok: true, revoked: true };
  }

  if (path === '/api/admin/access-report') {
    return {
      organizationId: 'rekker-demo',
      generatedAt: new Date().toISOString(),
      roles: [
        { role: 'hr_admin', defaultScope: 'organization', permissionCount: 16, canReadSensitivePii: true, canApprovePayroll: false, canVerifyStatutory: true, permissions: [], sodSelfConflicts: [] },
        { role: 'finance_controller', defaultScope: 'organization', permissionCount: 12, canReadSensitivePii: false, canApprovePayroll: true, canVerifyStatutory: true, permissions: [], sodSelfConflicts: [] },
        { role: 'department_manager', defaultScope: 'department', permissionCount: 7, canReadSensitivePii: false, canApprovePayroll: false, canVerifyStatutory: false, permissions: [], sodSelfConflicts: [] },
        { role: 'employee', defaultScope: 'self', permissionCount: 4, canReadSensitivePii: false, canApprovePayroll: false, canVerifyStatutory: false, permissions: [], sodSelfConflicts: [] },
        { role: 'auditor', defaultScope: 'organization', permissionCount: 5, canReadSensitivePii: false, canApprovePayroll: false, canVerifyStatutory: false, permissions: [], sodSelfConflicts: [] },
      ],
      sodConflictRules: [
        {
          id: 'sod-payroll-maker-checker',
          title: 'Payroll Preparation vs Final Disbursement Approval',
          rationale: 'Prevents a single operator from calculating payroll adjustments and unilaterally releasing M-Pesa B2C funds.',
          conflictingPermissions: ['payroll.prepare', 'payroll.approve'],
        },
        {
          id: 'sod-audit-vs-mutation',
          title: 'Independent Audit Oversight vs Operational Record Mutation',
          rationale: 'Ensures audit verification accounts cannot modify employee salaries, leave ledgers, or audit logs.',
          conflictingPermissions: ['audit.verify', 'employees.write'],
        },
      ],
      activeDelegations: FALLBACK_DELEGATIONS.filter((d) => d.status === 'active'),
      recentSensitiveAccessCount: 0,
      recentSensitiveAccess: [],
    };
  }

  if (path === '/api/admin/audit/verify') {
    return {
      valid: true,
      totalChecked: DEFAULT_AUDITS.length,
      brokenEntryId: null,
      genesisHash: '0'.repeat(64),
      headHash: 'static-preview-verified-chain',
      recentChain: DEFAULT_AUDITS.slice(0, 10).map((a, idx) => ({
        id: a.id,
        seq: idx + 1,
        action: a.action,
        occurredAt: a.occurredAt,
        prevHash: idx === 0 ? '0'.repeat(64) : `prev-hash-${idx}`,
        hash: `chain-hash-${idx + 1}`,
      })),
    };
  }

  if (path === '/api/admin/sensitive-access') {
    return { items: [], total: 0 };
  }

  if (path === '/api/approvals/inbox') {
    const leaveItems = DEFAULT_LEAVES
      .filter((l) => l.status === 'pending')
      .map((l) => ({
        id: l.id,
        category: 'leave' as const,
        title: `${l.leaveType.toUpperCase()} Leave (${l.days} days)`,
        requester: l.employeeName,
        employeeName: l.employeeName,
        department: DEFAULT_EMPS.find((e) => e.id === l.employeeId)?.departmentName ?? 'Operations',
        impactSummary: `${l.startDate} to ${l.endDate} · ${l.reason}`,
        priority: 'normal',
        currentStage: 'supervisor_review',
        submittedAt: l.submittedAt,
        canApprove: true,
        allowedActions: ['approve', 'reject'],
        href: '/leave',
        previousDecisions: [],
      }));
    const expenseItems = DEFAULT_EXPENSES
      .filter((x) => x.status === 'pending')
      .map((x) => ({
        id: x.id,
        category: 'expense' as const,
        title: x.title,
        requester: x.employeeName,
        employeeName: x.employeeName,
        department: x.category,
        impactSummary: `KES ${x.amountKes.toLocaleString()} · Receipt ${x.receiptReference ?? 'Pending'}`,
        priority: 'normal',
        currentStage: 'finance_review',
        submittedAt: x.createdAt,
        canApprove: true,
        allowedActions: ['approve', 'reject'],
        href: '/expenses',
        previousDecisions: [],
      }));
    const swapItems = FALLBACK_SHIFT_SWAPS
      .filter((s) => s.status === 'pending')
      .map((s) => ({
        id: s.id,
        category: 'shift_swap' as const,
        title: `Shift Swap: ${s.currentShiftName} -> ${s.proposedShiftName}`,
        requester: s.requestingEmployeeName,
        employeeName: s.requestingEmployeeName,
        department: 'Production & Logistics',
        impactSummary: `Cover with ${s.targetEmployeeName} · ${s.reason}`,
        priority: 'normal',
        currentStage: 'line_supervisor',
        submittedAt: s.createdAt,
        canApprove: true,
        allowedActions: ['approve', 'reject'],
        href: '/workforce-erp',
        previousDecisions: [],
      }));
    const items = [...leaveItems, ...expenseItems, ...swapItems];
    const countsByCategory: Record<string, number> = {};
    for (const item of items) {
      countsByCategory[item.category] = (countsByCategory[item.category] ?? 0) + 1;
    }
    return { items, total: items.length, countsByCategory };
  }

  if (path.startsWith('/api/approvals/inbox/') && path.endsWith('/decision') && method === 'POST') {
    const parts = path.split('/');
    const category = parts[4] ?? '';
    const itemId = parts[5] ?? '';
    const action = String(parsedBody.action ?? parsedBody.decision ?? 'approve');
    if (category === 'leave') {
      const target = DEFAULT_LEAVES.find((l) => l.id === itemId);
      if (target) {
        target.status = action === 'approve' ? 'approved' : 'rejected';
        target.decidedAt = new Date().toISOString();
      }
    } else if (category === 'expense') {
      const target = DEFAULT_EXPENSES.find((x) => x.id === itemId);
      if (target) {
        target.status = action === 'approve' || action === 'reimburse' ? 'approved' : 'rejected';
        target.decidedAt = new Date().toISOString();
      }
    } else if (category === 'shift_swap') {
      const target = FALLBACK_SHIFT_SWAPS.find((s) => s.id === itemId);
      if (target) target.status = action === 'approve' ? 'approved' : 'rejected';
    }
    DEFAULT_AUDITS.unshift({
      id: `audit-${Date.now()}`,
      occurredAt: new Date().toISOString(),
      actor: 'David Kibet (HR Admin)',
      action: `INBOX_${category.toUpperCase()}_${action.toUpperCase()}`,
      targetType: category || 'approval_item',
      targetId: itemId,
      summary: `Recorded '${action}' decision on ${category} item ${itemId}.`,
      isDemo: true,
    });
    return { ok: true, category, itemId, action, recordedAt: new Date().toISOString() };
  }

  if (path === '/api/setup/status' || (path.startsWith('/api/setup/validate-step/') && method === 'POST')) {
    const steps = [
      {
        stepNumber: 1,
        id: 'organization_profile',
        title: 'Organization Profile & Departments',
        description: 'Company entities, locations, departments, and working calendars.',
        status: 'complete',
        checks: [
          { key: 'org', label: 'Primary Rekker tenant configured', passed: true, detail: 'Rekker Limited' },
          { key: 'depts', label: 'Departments seeded', passed: true, detail: `${DEFAULT_DEPTS.length} active units` },
        ],
        blockingIssues: [],
        actionHref: '/people',
      },
      {
        stepNumber: 2,
        id: 'workforce_directory',
        title: 'Employee Roster & §10 Particulars',
        description: 'Active workforce directory and Kenyan Employment Act §10 coverage.',
        status: 'complete',
        checks: [
          { key: 'headcount', label: 'Workforce records active', passed: true, detail: `${DEFAULT_EMPS.length} employees` },
        ],
        blockingIssues: [],
        actionHref: '/people',
      },
      {
        stepNumber: 3,
        id: 'kenya_statutory_payroll',
        title: 'Kenyan Statutory Rates & PAYE/NSSF/SHIF/AHL',
        description: 'Legal review signoff on active statutory schedule.',
        status: 'complete',
        checks: [
          { key: 'schedule', label: 'Active statutory schedule loaded', passed: true, detail: 'Kenya 2026 Schedule' },
        ],
        blockingIssues: [],
        actionHref: '/payroll',
      },
      {
        stepNumber: 4,
        id: 'integrations',
        title: 'External Integrations & Credentials',
        description: 'Daraja M-Pesa B2C, Email relay, OpenAI LLM, and Python ML.',
        status: 'awaiting_credentials',
        checks: [
          { key: 'ml_engine', label: 'Live API & Python ML Backend', passed: false, detail: 'Running in static browser preview mode' },
        ],
        blockingIssues: [],
        actionHref: '/diagnostics',
      },
    ];
    const completedSteps = steps.filter((s) => s.status === 'complete').length;
    const totalSteps = steps.length;
    const readinessPercentage = Math.round((completedSteps / totalSteps) * 100);
    if (path.startsWith('/api/setup/validate-step/')) {
      const stepId = path.split('/').pop() ?? '';
      const step = steps.find((s) => s.id === stepId) ?? steps[0]!;
      return { validatedAt: new Date().toISOString(), step, overallReadinessPercentage: readinessPercentage, goLiveReady: false };
    }
    return {
      completedSteps,
      totalSteps,
      readinessPercentage,
      goLiveReady: false,
      steps,
    };
  }

  if (path === '/api/metrics/catalog') {
    const items = FALLBACK_GOVERNED_METRICS.map((m) => ({ ...m, authorizedForCaller: true }));
    return {
      items,
      total: items.length,
      governanceNote: 'Static preview governed metrics with small-group privacy suppression (minimumGroupSize enforced).',
    };
  }

  if (path.startsWith('/api/metrics/compute/')) {
    const metricId = path.replace('/api/metrics/compute/', '');
    const def = FALLBACK_GOVERNED_METRICS.find((m) => m.id === metricId) ?? FALLBACK_GOVERNED_METRICS[0]!;
    const deptFilter = searchParams.get('department') || null;
    const scopedEmps = DEFAULT_EMPS.filter((e) => !deptFilter || e.departmentName === deptFilter);
    const activeRun = FALLBACK_PAYROLL_RUNS[0];
    let value: number | null = scopedEmps.length;
    let breakdown: Array<{ label: string; value: number; suppressed?: boolean }> = [];

    if (def.id === 'workforce_headcount_total') {
      value = scopedEmps.length;
      const byDept = new Map<string, number>();
      for (const e of scopedEmps) byDept.set(e.departmentName, (byDept.get(e.departmentName) ?? 0) + 1);
      breakdown = Array.from(byDept.entries()).map(([label, count]) => ({ label, value: count, suppressed: count < def.minimumGroupSize }));
    } else if (def.id === 'workforce_active_count') {
      const activeOnly = scopedEmps.filter((e) => e.status === 'active');
      value = activeOnly.length;
    } else if (def.id === 'leave_pending_approvals') {
      value = DEFAULT_LEAVES.filter((l) => l.status === 'pending').length;
    } else if (def.id === 'payroll_gross_monthly_kes') {
      value = activeRun?.totalGross ?? 1625000;
    } else if (def.id === 'payroll_employer_statutory_kes') {
      value = (activeRun?.totalNssf ?? 84000) + (activeRun?.totalHousingLevy ?? 24375) + scopedEmps.length * 50;
    } else if (def.id === 'workforce_casual_conversion_alerts') {
      value = scopedEmps.filter((e) => e.employmentType === 'casual').length;
    } else if (def.id === 'operations_shift_coverage_pct') {
      const onLeave = scopedEmps.filter((e) => e.status === 'on_leave').length;
      value = scopedEmps.length > 0 ? Math.round(((scopedEmps.length - onLeave) / scopedEmps.length) * 100) : 100;
    } else if (def.id === 'safety_osh_open_incidents') {
      value = FALLBACK_OSH_INCIDENTS.filter((i) => i.status !== 'closed').length;
    } else if (def.id === 'brands_labour_cost_allocation_kes') {
      value = (activeRun?.totalGross ?? 1625000) + (activeRun?.totalNssf ?? 84000) + (activeRun?.totalHousingLevy ?? 24375);
    }

    const suppressedSmallGroup = Boolean(deptFilter && scopedEmps.length > 0 && scopedEmps.length < def.minimumGroupSize);
    if (suppressedSmallGroup) value = null;

    return {
      definition: { ...def, authorizedForCaller: true },
      value,
      suppressedSmallGroup,
      ...(suppressedSmallGroup ? { suppressionReason: `Filtered group size (${scopedEmps.length}) is smaller than minimumGroupSize (${def.minimumGroupSize}).` } : {}),
      breakdown,
      provenance: {
        metricIds: [def.id],
        asOf: new Date().toISOString(),
        rowCount: scopedEmps.length,
        filters: { organizationId: 'rekker-demo', department: deptFilter },
        minimumGroupSizeEnforced: def.minimumGroupSize,
        sourceMode: 'static_browser_fallback',
      },
    };
  }

  if (path === '/api/employees/casual-alerts') {
    const thresholdDays = Math.max(1, Math.min(365, Number(searchParams.get('thresholdDays') || 75)));
    const alerts = DEFAULT_EMPS
      .filter((e) => e.employmentType === 'casual')
      .map((e) => {
        const continuousDays = Math.max(0, Math.floor((Date.now() - new Date(e.startDate).getTime()) / 86400000));
        return {
          employeeId: e.id,
          employeeNumber: e.employeeNumber,
          fullName: `${e.firstName} ${e.lastName}`,
          location: e.location,
          startDate: e.startDate,
          continuousDays,
          daysTo90Threshold: Math.max(0, 90 - continuousDays),
          severity: continuousDays >= 90 ? ('overdue' as const) : ('approaching' as const),
          statutoryNote: 'Kenya Employment Act s.37 conversion review.',
        };
      })
      .filter((a) => a.continuousDays >= thresholdDays);
    return { thresholdDays, statutoryLimitDays: 90, totalAlerts: alerts.length, alerts };
  }

  if (path === '/api/reports/export-readiness' && method === 'POST') {
    const audience = String(parsedBody.audience ?? 'executive_leadership');
    const exportFormat = parsedBody.exportFormat === 'xlsx' || parsedBody.exportFormat === 'bundle' ? parsedBody.exportFormat : 'pdf';
    const maskIndividualNames = Boolean(parsedBody.maskIndividualNames);
    const includeSalaryTotals = Boolean(parsedBody.includeSalaryTotals);
    const requiresMasking = !maskIndividualNames && (audience === 'external_regulator_audit' || Boolean(parsedBody.includeCensusDirectory));
    const score = requiresMasking ? 3.2 : includeSalaryTotals ? 2.1 : 1.3;
    return {
      snapshot: {
        audience,
        exportFormat,
        maskIndividualNames,
        evaluatedAtUtc: new Date().toISOString(),
      },
      evaluation: {
        model: 'static-odpc-rubric',
        totalOutputTokens: 0,
        requiresOdpcMasking: { probability: requiresMasking ? 0.88 : 0.14, confidence: 0.91, flagged: requiresMasking },
        requiresStatutoryEscalation: { probability: 0.12, confidence: 0.89, flagged: false },
        recommendedDistributionTier: {
          choice: maskIndividualNames ? 'board_executive_summary' : 'hr_internal_restricted',
          confidence: 0.9,
          probabilities: { board_executive_summary: maskIndividualNames ? 0.82 : 0.18, hr_internal_restricted: maskIndividualNames ? 0.18 : 0.82 },
        },
        complianceRiskRubric: {
          score,
          normalizedScore: Math.round((score / 5) * 100) / 100,
          confidence: 0.9,
          topLevelIndex: Math.round(score),
          topLevelLabel: score >= 3 ? 'Elevated PII Exposure (Mask Recommended)' : 'Low-Moderate Governed Export',
          legend: { '1': 'Low', '2': 'Controlled', '3': 'Elevated', '4': 'Restricted' },
          probabilities: { Low: 0.4, Controlled: 0.35, Elevated: 0.25 },
        },
      },
    };
  }

  if (path === '/api/reports/export-audit' && method === 'POST') {
    const auditId = `audit-${Date.now()}`;
    DEFAULT_AUDITS.unshift({
      id: auditId,
      occurredAt: new Date().toISOString(),
      actor: 'David Kibet (HR Admin)',
      action: 'WORKFORCE_REPORT_EXPORTED',
      targetType: 'workforce_report',
      targetId: String(parsedBody.format ?? 'pdf'),
      summary: `Exported workforce analytics report (${String(parsedBody.format ?? 'pdf').toUpperCase()}).`,
      isDemo: true,
    });
    return { recorded: true, auditId, occurredAt: new Date().toISOString() };
  }

  if (path.startsWith('/api/payroll/runs/') && path.endsWith('/integrity-check')) {
    const runId = path.split('/')[4] ?? FALLBACK_PAYROLL_RUNS[0]?.id ?? 'run_2026_03';
    const activeCfg = DEFAULT_STATUTORY_CONFIGS.find((c) => c.isActive) ?? DEFAULT_STATUTORY_CONFIGS[0]!;
    return {
      runId,
      statutorySchedule: activeCfg.name,
      verificationStatus: 'verified',
      itemsChecked: DEFAULT_EMPS.length,
      passed: true,
      issueCount: 0,
      issues: [],
    };
  }

  if (path.startsWith('/api/payroll/statutory-configs/') && path.endsWith('/verify') && method === 'POST') {
    const cfgId = path.split('/')[4];
    const target = DEFAULT_STATUTORY_CONFIGS.find((c) => c.id === cfgId) ?? DEFAULT_STATUTORY_CONFIGS[0]!;
    return { ...target, verificationStatus: 'verified', verifiedAt: new Date().toISOString() };
  }

  if (path === '/api/workforce-erp/brands') {
    if (method === 'POST') {
      const code = String(parsedBody.code ?? 'BR').trim().toUpperCase() || 'BR';
      const existing = FALLBACK_BRANDS.find((b) => b.id === parsedBody.id || b.code === code);
      if (existing) {
        existing.name = String(parsedBody.name ?? existing.name);
        existing.category = String(parsedBody.category ?? existing.category);
        existing.allocationSharePct = Number(parsedBody.allocationSharePct ?? existing.allocationSharePct);
        existing.primarySite = String(parsedBody.primarySite ?? existing.primarySite);
        existing.costCentre = String(parsedBody.costCentre ?? existing.costCentre);
        existing.notes = String(parsedBody.notes ?? existing.notes);
        existing.updatedAt = new Date().toISOString();
      } else {
        FALLBACK_BRANDS.push({
          id: `brand-${Date.now()}`,
          organizationId: 'rekker-demo',
          code,
          name: String(parsedBody.name ?? 'New Rekker Brand'),
          category: String(parsedBody.category ?? 'Consumer Goods'),
          allocationSharePct: Number(parsedBody.allocationSharePct ?? 10),
          primarySite: String(parsedBody.primarySite ?? 'Nairobi Production Facility'),
          costCentre: String(parsedBody.costCentre ?? `CC-BRD-${code}`),
          isActive: true,
          notes: String(parsedBody.notes ?? ''),
          updatedAt: new Date().toISOString(),
        });
      }
    }
    const items = FALLBACK_BRANDS;
    const activeRun = FALLBACK_PAYROLL_RUNS[0];
    const totalGrossKes = activeRun?.totalGross ?? 1625000;
    const totalEmployerNssfKes = activeRun?.totalNssf ?? 84000;
    const totalEmployerAhlKes = activeRun?.totalHousingLevy ?? 24375;
    const totalEmployerNitaKes = DEFAULT_EMPS.length * 50;
    const totalLabourCostKes = totalGrossKes + totalEmployerNssfKes + totalEmployerAhlKes + totalEmployerNitaKes;
    const weightSum = items.reduce((s, b) => s + Math.max(0, b.allocationSharePct), 0) || 1;
    let running = 0;
    const allocations = items.map((brand, idx) => {
      const share = Math.max(0, brand.allocationSharePct) / weightSum;
      const allocatedCostKes = idx === items.length - 1 ? totalLabourCostKes - running : Math.round(totalLabourCostKes * share);
      if (idx < items.length - 1) running += allocatedCostKes;
      return {
        brandId: brand.id,
        code: brand.code,
        brandName: brand.name,
        category: brand.category,
        costCentre: brand.costCentre,
        primarySite: brand.primarySite,
        configuredSharePct: brand.allocationSharePct,
        normalizedSharePct: Math.round(share * 1000) / 10,
        allocatedCostKes,
      };
    });
    const costAllocation = {
      statutoryScheduleName: DEFAULT_STATUTORY_CONFIGS.find((c) => c.isActive)?.name ?? 'Kenya Statutory Schedule 2026',
      headcount: DEFAULT_EMPS.length,
      totalGrossKes,
      totalEmployerNssfKes,
      totalEmployerAhlKes,
      totalEmployerNitaKes,
      totalLabourCostKes,
      sumAllocatedKes: allocations.reduce((s, a) => s + a.allocatedCostKes, 0),
      exactReconciled: true,
      allocations,
    };
    return method === 'POST' ? { brand: items[items.length - 1], costAllocation } : { items, total: items.length, costAllocation };
  }

  if (path === '/api/workforce-erp/osh') {
    if (method === 'POST') {
      const rec: FallbackOshIncident = {
        id: `osh-${Date.now()}`,
        organizationId: 'rekker-demo',
        incidentNumber: `OSH-2026-00${FALLBACK_OSH_INCIDENTS.length + 1}`,
        site: String(parsedBody.site ?? 'Nairobi Production Facility'),
        departmentName: String(parsedBody.departmentName ?? 'Formulation & Filling'),
        category: (parsedBody.category ?? 'near_miss') as FallbackOshIncident['category'],
        severity: (parsedBody.severity ?? 'medium') as FallbackOshIncident['severity'],
        title: String(parsedBody.title ?? 'Safety Incident'),
        description: String(parsedBody.description ?? ''),
        immediateAction: String(parsedBody.immediateAction ?? ''),
        reportedByUserId: 'user_demo_admin_01',
        reportedByEmployeeId: '10000000-0000-4000-8000-000000000007',
        reportedByName: 'David Kibet',
        status: 'reported',
        correctiveOwner: parsedBody.correctiveOwner ? String(parsedBody.correctiveOwner) : null,
        reportedAt: new Date().toISOString(),
        closedAt: null,
      };
      FALLBACK_OSH_INCIDENTS.unshift(rec);
      return rec;
    }
    return { items: FALLBACK_OSH_INCIDENTS, total: FALLBACK_OSH_INCIDENTS.length, scope: 'organization' };
  }

  if (path.startsWith('/api/workforce-erp/osh/') && method === 'PATCH') {
    const id = path.replace('/api/workforce-erp/osh/', '');
    const inc = FALLBACK_OSH_INCIDENTS.find((i) => i.id === id);
    if (inc && parsedBody.status) {
      inc.status = parsedBody.status;
      if (parsedBody.status === 'closed') inc.closedAt = new Date().toISOString();
    }
    return inc ?? { ok: true };
  }

  // Never report success for a write that nothing handled.
  if (method !== 'GET') throw new Error(PREVIEW_ONLY_MESSAGE);
  return { ok: true };
}

