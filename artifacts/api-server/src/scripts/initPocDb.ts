import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  attendanceRecordsTable,
  candidatesTable,
  closeDbPool,
  db,
  departmentsTable,
  employeesTable,
  expensesTable,
  goalsTable,
  jobRequisitionsTable,
  leavePoliciesTable,
  leaveRequestsTable,
  membershipsTable,
  organizationsTable,
  payrollItemsTable,
  payrollRunsTable,
  pool,
  positionsTable,
  publicHolidaysTable,
  statutoryConfigsTable,
  systemSettingsTable,
  usersTable,
  workSchedulesTable,
} from "@workspace/db";
import { recordAuditEvent } from "../lib/auditService";
import { hashPassword } from "../lib/authService";
import {
  calculateKenyaStatutoryWithConfig,
  createDefaultStatutoryConfigs,
} from "../lib/kenyaPayrollEngine";
import { encryptSensitiveField } from "../lib/security";
import { PEOPLEOS_ROLES } from "../middlewares/peopleosAccess";
import {
  daysToHundredths,
  postLeaveLedgerTransaction,
} from "../services/leaveLedgerService";

if (process.env.NODE_ENV === "production") {
  throw new Error("PoC database initialization is forbidden when NODE_ENV=production.");
}

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = "pglite://./.local/rekker-poc-pgdata";
}

const ORG_ID = process.env.PEOPLEOS_ORGANIZATION_ID ?? "rekker-demo";

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

async function applySqlMigrations() {
  const migrationsDir = path.resolve(process.cwd(), "../../lib/db/migrations");
  const fallbackDir = path.resolve(process.cwd(), "lib/db/migrations");
  const resolvedDir = fs.existsSync(migrationsDir) ? migrationsDir : fallbackDir;
  const files = fs
    .readdirSync(resolvedDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const execPool = pool as unknown as {
    exec?: (sql: string) => Promise<unknown>;
    query: (sql: string) => Promise<unknown>;
  };

  for (const file of files) {
    const sql = fs.readFileSync(path.join(resolvedDir, file), "utf8");
    if (typeof execPool.exec === "function") {
      await execPool.exec(sql);
    } else {
      await execPool.query(sql);
    }
  }
  console.log(`Applied ${files.length} SQL migrations cleanly (${files[0]} .. ${files[files.length - 1]}).`);
}

async function seedPocWorkspace() {
  const [existingOrg] = await db
    .select({ id: organizationsTable.id })
    .from(organizationsTable)
    .where(eq(organizationsTable.id, ORG_ID))
    .limit(1);

  if (!existingOrg) {
    await db
      .insert(organizationsTable)
      .values({
        id: ORG_ID,
        name: "Rekker Limited (Kenya Pilot)",
        defaultTimezone: "Africa/Nairobi",
        isDemo: true,
      })
      .onConflictDoNothing();
  }

  await db
    .insert(systemSettingsTable)
    .values({
      organizationId: ORG_ID,
      organizationName: "Rekker Limited (Kenya Pilot)",
      defaultTimezone: "Africa/Nairobi",
      workingDaysJson: "[1,2,3,4,5]",
      holidayCountry: "KE",
      leaveApprovalChainJson: '["department_manager","hr_manager"]',
      allowSelfApproval: false,
      requireAdminMfa: false,
      emailNotificationMode: process.env.EMAIL_WEBHOOK_URL ? "webhook" : "dev_log",
      auditRetentionDays: 2555,
    })
    .onConflictDoNothing();

  const departments = [
    {
      id: "20000000-0000-4000-8000-000000000001",
      organizationId: ORG_ID,
      code: "MFG",
      name: "Formulation & Filling",
      description: "Automated blending, bottle filling, and KEBS quality testing lines.",
      location: "Nairobi Industrial Area Plant",
      budgetedPositions: 14,
    },
    {
      id: "20000000-0000-4000-8000-000000000002",
      organizationId: ORG_ID,
      code: "DIST",
      name: "Logistics & Distribution",
      description: "Fleet dispatch, regional cold-chain hubs, and distributor delivery.",
      location: "Mombasa Road Distribution Hub",
      budgetedPositions: 12,
    },
    {
      id: "20000000-0000-4000-8000-000000000003",
      organizationId: ORG_ID,
      code: "BRAND",
      name: "Brand & Commercial Marketing",
      description: "Retail activations, key accounts, and trade marketing across Kenya.",
      location: "Westlands Commercial Office",
      budgetedPositions: 8,
    },
    {
      id: "20000000-0000-4000-8000-000000000004",
      organizationId: ORG_ID,
      code: "PEOPLE",
      name: "People Operations & Finance",
      description: "HR compliance, statutory payroll governance, and financial controls.",
      location: "Nairobi HQ",
      budgetedPositions: 6,
    },
  ];
  await db.insert(departmentsTable).values(departments).onConflictDoNothing();

  const positions = [
    {
      id: "21000000-0000-4000-8000-000000000001",
      organizationId: ORG_ID,
      departmentId: departments[0]!.id,
      positionCode: "POS-MFG-01",
      title: "Production Manager",
      location: "Nairobi Industrial Area Plant",
      grade: "M1",
      employmentCategory: "management",
      headcountLimit: 1,
      status: "occupied",
      isCriticalRole: true,
    },
    {
      id: "21000000-0000-4000-8000-000000000002",
      organizationId: ORG_ID,
      departmentId: departments[3]!.id,
      positionCode: "POS-HR-01",
      title: "HR Director",
      location: "Nairobi HQ",
      grade: "E1",
      employmentCategory: "executive",
      headcountLimit: 1,
      status: "occupied",
      isCriticalRole: true,
    },
    {
      id: "21000000-0000-4000-8000-000000000003",
      organizationId: ORG_ID,
      departmentId: departments[0]!.id,
      positionCode: "POS-QA-02",
      title: "Quality Assurance Microbiologist",
      location: "Nairobi Industrial Area Plant",
      grade: "S2",
      employmentCategory: "staff",
      headcountLimit: 1,
      status: "vacant",
      isCriticalRole: true,
    },
  ];
  await db.insert(positionsTable).values(positions).onConflictDoNothing();

  const activeEmployees = [
    {
      id: "10000000-0000-4000-8000-000000000001",
      empNo: "REK-001",
      firstName: "Achieng",
      lastName: "Odhiambo",
      email: "achieng.odhiambo@rekker-demo.invalid",
      phone: "+254712000101",
      kraPin: "A014582910K",
      nationalId: "28419022",
      nssfNo: "NS-9910421",
      shaNo: "SHA-882011",
      jobTitle: "Production Manager",
      deptId: departments[0]!.id,
      managerId: null,
      location: "Nairobi Industrial Area Plant",
      employmentType: "permanent",
      status: "active",
      salary: 220000,
      allowances: 25000,
      startDate: "2022-03-01",
      skills: ["KEBS GMP", "HACCP", "Line Operations", "ISO 9001"],
    },
    {
      id: "10000000-0000-4000-8000-000000000002",
      empNo: "REK-002",
      firstName: "Mwangi",
      lastName: "Kariuki",
      email: "mwangi.kariuki@rekker-demo.invalid",
      phone: "+254712000102",
      kraPin: "A019204112M",
      nationalId: "31204419",
      nssfNo: "NS-9910422",
      shaNo: "SHA-882012",
      jobTitle: "Filling Line Technician",
      deptId: departments[0]!.id,
      managerId: "10000000-0000-4000-8000-000000000001",
      location: "Nairobi Industrial Area Plant",
      employmentType: "permanent",
      status: "active",
      salary: 78000,
      allowances: 8000,
      startDate: "2024-04-15",
      skills: ["PLC Filling", "Sanitation SOP", "Safety Lockout"],
    },
    {
      id: "10000000-0000-4000-8000-000000000003",
      empNo: "REK-003",
      firstName: "Juma",
      lastName: "Omondi",
      email: "juma.omondi@rekker-demo.invalid",
      phone: "+254712000103",
      kraPin: "A011892340J",
      nationalId: "26551908",
      nssfNo: "NS-9910423",
      shaNo: "SHA-882013",
      jobTitle: "Distribution & Fleet Manager",
      deptId: departments[1]!.id,
      managerId: null,
      location: "Mombasa Road Distribution Hub",
      employmentType: "permanent",
      status: "active",
      salary: 185000,
      allowances: 20000,
      startDate: "2021-11-01",
      skills: ["Cold Chain", "Fleet Safety", "NTSA Compliance"],
    },
    {
      id: "10000000-0000-4000-8000-000000000004",
      empNo: "REK-004",
      firstName: "Wanjiku",
      lastName: "Kimani",
      email: "wanjiku.kimani@rekker-demo.invalid",
      phone: "+254712000104",
      kraPin: "A018723419W",
      nationalId: "33912084",
      nssfNo: "NS-9910424",
      shaNo: "SHA-882014",
      jobTitle: "Route Dispatch Coordinator",
      deptId: departments[1]!.id,
      managerId: "10000000-0000-4000-8000-000000000003",
      location: "Mombasa Road Distribution Hub",
      employmentType: "fixed_term",
      status: "probation",
      salary: 92000,
      allowances: 10000,
      startDate: isoDateDaysAgo(60),
      skills: ["Dispatch Routing", "Inventory ERP", "KEBS Manifest"],
    },
    {
      id: "10000000-0000-4000-8000-000000000005",
      empNo: "REK-005",
      firstName: "Brenda",
      lastName: "Mutheu",
      email: "brenda.mutheu@rekker-demo.invalid",
      phone: "+254712000105",
      kraPin: "A015612890B",
      nationalId: "30198442",
      nssfNo: "NS-9910425",
      shaNo: "SHA-882015",
      jobTitle: "Brand Marketing Lead",
      deptId: departments[2]!.id,
      managerId: null,
      location: "Westlands Commercial Office",
      employmentType: "permanent",
      status: "active",
      salary: 165000,
      allowances: 15000,
      startDate: "2023-01-10",
      skills: ["Retail Activation", "Distributor Growth", "Trade Promo"],
    },
    {
      id: "10000000-0000-4000-8000-000000000006",
      empNo: "REK-006",
      firstName: "Brian",
      lastName: "Kiprotich",
      email: "brian.kiprotich@rekker-demo.invalid",
      phone: "+254712000106",
      kraPin: "A017349120P",
      nationalId: "32819055",
      nssfNo: "NS-9910426",
      shaNo: "SHA-882016",
      jobTitle: "Finance & Payroll Controller",
      deptId: departments[3]!.id,
      managerId: "10000000-0000-4000-8000-000000000007",
      location: "Nairobi HQ",
      employmentType: "permanent",
      status: "active",
      salary: 210000,
      allowances: 20000,
      startDate: "2022-08-01",
      skills: ["KRA PAYE", "IFRS", "M-Pesa Reconciliation", "Payroll Controls"],
    },
    {
      id: "10000000-0000-4000-8000-000000000007",
      empNo: "REK-007",
      firstName: "Grace",
      lastName: "Nyambura",
      email: "grace.nyambura@rekker-demo.invalid",
      phone: "+254712000107",
      kraPin: "A010448129G",
      nationalId: "25901124",
      nssfNo: "NS-9910427",
      shaNo: "SHA-882017",
      jobTitle: "HR Director",
      deptId: departments[3]!.id,
      managerId: null,
      location: "Nairobi HQ",
      employmentType: "permanent",
      status: "active",
      salary: 260000,
      allowances: 30000,
      startDate: "2020-05-01",
      skills: ["Kenya Employment Act", "ODPC Compliance", "HR Strategy"],
    },
    {
      id: "10000000-0000-4000-8000-000000000008",
      empNo: "REK-008",
      firstName: "Kevin",
      lastName: "Wekesa",
      email: "kevin.wekesa@rekker-demo.invalid",
      phone: "+254712000108",
      kraPin: "A018812034V",
      nationalId: "34102991",
      nssfNo: "NS-9910428",
      shaNo: "SHA-882018",
      jobTitle: "Heavy Commercial Driver",
      deptId: departments[1]!.id,
      managerId: "10000000-0000-4000-8000-000000000003",
      location: "Mombasa Road Distribution Hub",
      employmentType: "permanent",
      status: "active",
      salary: 68000,
      allowances: 12000,
      startDate: "2023-09-01",
      skills: ["PSV Class CE", "Defensive Driving", "Cold Chain Cargo"],
    },
  ];

  // Historical exited employees so PostgreSQL also retains >=20 historical workforce records for analytics
  const exitedEmployees = Array.from({ length: 20 }, (_, i) => ({
    id: `10000000-0000-4000-9000-${String(i + 1).padStart(12, "0")}`,
    empNo: `REK-HIST-${String(i + 101)}`,
    firstName: `Former`,
    lastName: `Staff ${i + 1}`,
    email: `former.staff.${i + 1}@rekker-demo.invalid`,
    phone: `+254712990${String(i + 100)}`,
    jobTitle: i % 2 === 0 ? "Packaging Operator" : "Field Merchandiser",
    deptId: departments[i % 3]!.id,
    location: "Nairobi Industrial Area Plant",
    employmentType: "fixed_term",
    status: "terminated",
    salary: 48000 + (i % 5) * 7500,
    allowances: 4000,
    startDate: "2022-01-15",
    contractEndDate: "2025-11-30",
    skills: ["Packaging", "Merchandising"],
  }));

  for (const e of activeEmployees) {
    await db
      .insert(employeesTable)
      .values({
        id: e.id,
        organizationId: ORG_ID,
        employeeNumber: e.empNo,
        firstName: e.firstName,
        lastName: e.lastName,
        workEmail: e.email,
        phone: e.phone,
        kraPin: encryptSensitiveField(e.kraPin),
        nationalId: encryptSensitiveField(e.nationalId),
        nssfNo: e.nssfNo,
        shaNo: e.shaNo,
        jobTitle: e.jobTitle,
        departmentId: e.deptId,
        managerId: e.managerId,
        location: e.location,
        timezone: "Africa/Nairobi",
        employmentType: e.employmentType,
        status: e.status,
        baseSalary: e.salary,
        allowances: e.allowances,
        startDate: e.startDate,
        skillsJson: JSON.stringify(e.skills),
        isDemo: true,
      })
      .onConflictDoNothing();
  }

  for (const h of exitedEmployees) {
    await db
      .insert(employeesTable)
      .values({
        id: h.id,
        organizationId: ORG_ID,
        employeeNumber: h.empNo,
        firstName: h.firstName,
        lastName: h.lastName,
        workEmail: h.email,
        phone: h.phone,
        jobTitle: h.jobTitle,
        departmentId: h.deptId,
        location: h.location,
        timezone: "Africa/Nairobi",
        employmentType: h.employmentType,
        status: h.status,
        baseSalary: h.salary,
        allowances: h.allowances,
        startDate: h.startDate,
        contractEndDate: h.contractEndDate,
        skillsJson: JSON.stringify(h.skills),
        isDemo: true,
      })
      .onConflictDoNothing();
  }

  // First-party Argon2id Users & Memberships
  const demoPassHash = await hashPassword("RekkerDemo!2026");
  const pocUsers = [
    {
      id: "user_demo_admin_01",
      email: "demo.hradmin@rekker-demo.invalid",
      fullName: "Grace Nyambura (HR Admin)",
      role: PEOPLEOS_ROLES.hrAdmin,
      employeeId: "10000000-0000-4000-8000-000000000007",
    },
    {
      id: "user_demo_payroll_01",
      email: "demo.finance@rekker-demo.invalid",
      fullName: "Brian Kiprotich (Finance & Payroll Checker)",
      role: PEOPLEOS_ROLES.financeManager,
      employeeId: "10000000-0000-4000-8000-000000000006",
    },
    {
      id: "user_demo_manager_01",
      email: "demo.manager@rekker-demo.invalid",
      fullName: "Achieng Odhiambo (Dept Manager)",
      role: PEOPLEOS_ROLES.departmentManager,
      employeeId: "10000000-0000-4000-8000-000000000001",
    },
    {
      id: "user_demo_employee_01",
      email: "demo.employee@rekker-demo.invalid",
      fullName: "Mwangi Kariuki (Employee)",
      role: PEOPLEOS_ROLES.employee,
      employeeId: "10000000-0000-4000-8000-000000000002",
    },
  ];

  for (const u of pocUsers) {
    await db
      .insert(usersTable)
      .values({
        id: u.id,
        organizationId: ORG_ID,
        email: u.email,
        passwordHash: demoPassHash,
        fullName: u.fullName,
        role: u.role,
        employeeId: u.employeeId,
        isActive: true,
        isDemo: true,
      })
      .onConflictDoNothing();

    await db
      .insert(membershipsTable)
      .values({
        userId: u.id,
        organizationId: ORG_ID,
        role: u.role,
        employeeId: u.employeeId,
      })
      .onConflictDoNothing();
  }

  // Work Schedules & Kenya Public Holidays (2026)
  await db
    .insert(workSchedulesTable)
    .values({
      organizationId: ORG_ID,
      code: "KE_STANDARD_5D",
      name: "Nairobi Standard (Mon-Fri, 08:00-17:00 EAT)",
      patternType: "5_day",
      workdaysJson: "[1,2,3,4,5]",
      hoursPerDay: 8,
      isDefault: true,
    })
    .onConflictDoNothing();

  const keHolidays = [
    { date: "2026-01-01", name: "New Year's Day" },
    { date: "2026-05-01", name: "Labour Day" },
    { date: "2026-06-01", name: "Madaraka Day" },
    { date: "2026-10-10", name: "Mazingira Day" },
    { date: "2026-10-20", name: "Mashujaa Day" },
    { date: "2026-12-12", name: "Jamhuri Day" },
    { date: "2026-12-25", name: "Christmas Day" },
    { date: "2026-12-26", name: "Utamaduni / Boxing Day" },
  ];
  for (const h of keHolidays) {
    await db
      .insert(publicHolidaysTable)
      .values({
        organizationId: ORG_ID,
        holidayDate: h.date,
        name: h.name,
        holidayType: "gazetted",
        year: 2026,
        isActive: true,
      })
      .onConflictDoNothing();
  }

  // Leave Policies & Append-Only Opening Balances
  const policies = [
    { code: "annual", name: "Annual Leave", entitlementDays: 21, accrualMethod: "monthly" },
    { code: "sick", name: "Sick Leave", entitlementDays: 14, accrualMethod: "annual" },
    { code: "maternity", name: "Maternity Leave", entitlementDays: 90, accrualMethod: "annual" },
    { code: "paternity", name: "Paternity Leave", entitlementDays: 14, accrualMethod: "annual" },
  ];
  for (const p of policies) {
    await db
      .insert(leavePoliciesTable)
      .values({
        organizationId: ORG_ID,
        code: p.code,
        name: p.name,
        entitlementDays: p.entitlementDays,
        accrualMethod: p.accrualMethod,
        active: true,
      })
      .onConflictDoNothing();
  }

  const leaveYear = new Date().getUTCFullYear();
  for (const e of activeEmployees) {
    await postLeaveLedgerTransaction({
      organizationId: ORG_ID,
      employeeId: e.id,
      leaveTypeCode: "annual",
      leaveYear,
      entryType: "opening_balance",
      deltaHundredths: daysToHundredths(0),
      reason: `Pilot workspace annual entitlement initialized (${leaveYear})`,
      idempotencyKey: `poc-open-annual-${e.id}-${leaveYear}`,
      createdByUserId: "user_demo_admin_01",
      entitlementDays: 21,
      accrualMethod: "monthly",
    });
  }

  await db
    .insert(leaveRequestsTable)
    .values({
      id: "30000000-0000-4000-8000-000000000001",
      organizationId: ORG_ID,
      employeeId: activeEmployees[1]!.id,
      leaveType: "annual",
      startDate: isoDateDaysAgo(-10),
      endDate: isoDateDaysAgo(-7),
      days: 4,
      reason: "Upcountry family travel — line handoff arranged with Production Supervisor.",
      status: "pending",
      isDemo: true,
    })
    .onConflictDoNothing();

  // Statutory Payroll Schedule + Historical Payroll Runs (for reconciliation & ML anomalies)
  const defaultConfigs = createDefaultStatutoryConfigs(ORG_ID);
  const activeSchedule =
    defaultConfigs.find((c) => c.isActive) ?? defaultConfigs[0]!;

  for (const cfg of defaultConfigs) {
    await db
      .insert(statutoryConfigsTable)
      .values({
        organizationId: ORG_ID,
        name: cfg.name,
        effectiveFrom: cfg.effectiveFrom,
        effectiveTo: cfg.effectiveTo ?? null,
        configJson: JSON.stringify(cfg),
        isActive: cfg.isActive,
        createdByUserId: "user_demo_admin_01",
      })
      .onConflictDoNothing();
  }

  const existingRuns = await db
    .select({ id: payrollRunsTable.id })
    .from(payrollRunsTable)
    .where(eq(payrollRunsTable.organizationId, ORG_ID));
  if (existingRuns.length === 0) {
    const runId = "60000000-0000-4000-8000-000000000001";
    const items = activeEmployees.map((emp) => {
      const calc = calculateKenyaStatutoryWithConfig(
        emp.salary,
        emp.allowances,
        0,
        activeSchedule,
      );
      return { emp, calc };
    });
    const sum = <K extends keyof (typeof items)[0]["calc"]>(k: K) =>
      items.reduce((acc, x) => acc + Number(x.calc[k]), 0);

    await db.insert(payrollRunsTable).values({
      id: runId,
      organizationId: ORG_ID,
      period: "2026-11",
      totalGross: sum("grossPay"),
      totalNet: sum("netPay"),
      totalPaye: sum("netPaye"),
      totalNssf: sum("totalNssf"),
      totalSha: sum("sha"),
      totalHousingLevy: sum("housingLevy"),
      status: "approved",
      statutoryConfigId: activeSchedule.id,
      statutoryConfigName: activeSchedule.name,
      statutoryConfigSnapshotJson: JSON.stringify(activeSchedule),
      createdByUserId: "user_demo_admin_01",
      approvedByUserId: "user_demo_payroll_01",
      approvedAt: new Date(),
    });

    for (const { emp, calc } of items) {
      await db.insert(payrollItemsTable).values({
        payrollRunId: runId,
        employeeId: emp.id,
        baseSalary: emp.salary,
        allowances: emp.allowances,
        overtimePay: 0,
        grossPay: calc.grossPay,
        nssfTier1: calc.nssfTier1,
        nssfTier2: calc.nssfTier2,
        totalNssf: calc.totalNssf,
        sha: calc.sha,
        housingLevy: calc.housingLevy,
        taxablePay: calc.taxablePay,
        netPaye: calc.netPaye,
        totalDeductions: calc.totalDeductions,
        netPay: calc.netPay,
      });
    }
  }

  // Attendance records & Goals (feeds Attendance + ML Sentiment/Anomaly models)
  const existingAttendance = await db
    .select({ id: attendanceRecordsTable.id })
    .from(attendanceRecordsTable)
    .where(eq(attendanceRecordsTable.organizationId, ORG_ID));
  if (existingAttendance.length === 0) {
    for (const dayOffset of [1, 2, 3, 4]) {
      const dateStr = isoDateDaysAgo(dayOffset);
      for (const emp of activeEmployees.slice(0, 6)) {
        await db.insert(attendanceRecordsTable).values({
          organizationId: ORG_ID,
          employeeId: emp.id,
          date: dateStr,
          shift: "Day Shift (08:00-17:00 EAT)",
          clockIn: emp.id.endsWith("004") && dayOffset === 2 ? "08:28" : "07:54",
          clockOut: "17:12",
          status: emp.id.endsWith("004") && dayOffset === 2 ? "late" : "on_time",
          overtimeHours: emp.id.endsWith("002") ? 2 : 0,
        });
      }
    }
  }

  const existingGoals = await db
    .select({ id: goalsTable.id })
    .from(goalsTable)
    .where(eq(goalsTable.organizationId, ORG_ID));
  if (existingGoals.length === 0) {
    await db.insert(goalsTable).values([
      {
        organizationId: ORG_ID,
        employeeId: activeEmployees[0]!.id,
        title: "Zero KEBS Batch Non-Conformities",
        description: "Maintain >= 99.5% batch quality pass rate across Formulation & Filling lines.",
        category: "Quality & Operations",
        targetDate: "2026-12-31",
        progress: 92,
        status: "on_track",
      },
      {
        organizationId: ORG_ID,
        employeeId: activeEmployees[1]!.id,
        title: "Reduce Line B Changeover Downtime",
        description: "Heavy overtime pressure during peak seasonal demand; complete automation SOP training.",
        category: "Production Efficiency",
        targetDate: "2026-12-31",
        progress: 68,
        status: "in_progress",
      },
    ]);
  }

  // Recruitment requisition + Candidate at "offer" stage ready for 1-click Convert & Email Invite
  const reqId = "70000000-0000-4000-8000-000000000001";
  await db
    .insert(jobRequisitionsTable)
    .values({
      id: reqId,
      organizationId: ORG_ID,
      departmentId: departments[0]!.id,
      positionId: positions[2]!.id,
      title: "Quality Assurance Microbiologist",
      location: "Nairobi Industrial Area Plant",
      employmentType: "permanent",
      status: "published",
      minSalary: 110000,
      maxSalary: 145000,
      openings: 1,
      description: "Lead microbiological QC release testing, HACCP audits, and KEBS compliance.",
      requirementsJson: JSON.stringify(["Microbiology BSc", "HACCP", "KEBS Standards", "ISO 17025"]),
    })
    .onConflictDoNothing();

  await db
    .insert(candidatesTable)
    .values({
      id: "71000000-0000-4000-8000-000000000001",
      organizationId: ORG_ID,
      requisitionId: reqId,
      fullName: "Faith Chebet",
      email: "faith.chebet@rekker-demo.invalid",
      phone: "+254712000199",
      stage: "offer",
      experienceYears: 5,
      matchScore: 91,
      skillsSummary: "BSc Microbiology, ISO 17025 Lab Audits, HACCP & KEBS Compliance",
      notes: "Unanimous technical panel hire recommendation — ready to convert to employee + invite.",
    })
    .onConflictDoNothing();

  // Sample Expense Claim
  await db
    .insert(expensesTable)
    .values({
      id: "80000000-0000-4000-8000-000000000001",
      organizationId: ORG_ID,
      employeeId: activeEmployees[2]!.id,
      title: "Nakuru Cold-Chain Fleet Inspection Fuel & Tolls",
      category: "Travel & Fleet",
      amountKes: 12400,
      incurredDate: isoDateDaysAgo(3),
      receiptReference: "KRA-ETR-KE-88412",
      notes: "Verified ETR receipt attached for monthly hub inspection.",
      status: "pending",
    })
    .onConflictDoNothing();

  await recordAuditEvent({
    organizationId: ORG_ID,
    actorUserId: "user_demo_admin_01",
    actor: PEOPLEOS_ROLES.hrAdmin,
    action: "poc_workspace_initialized",
    targetType: "organization",
    targetId: ORG_ID,
    summary: "Initialized persistent PoC PostgreSQL workspace with Kenyan pilot records and hash-chained audit.",
    isDemo: true,
  });

  console.log("Seeded Rekker Limited PoC workspace cleanly into persistent PostgreSQL.");
}

async function main() {
  try {
    await applySqlMigrations();
    await seedPocWorkspace();
  } finally {
    await closeDbPool();
  }
}

void main();
