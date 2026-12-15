import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  buildExportFilename,
  buildNormalizedReportTables,
  formatNairobiTimestamp,
  type WorkforceReportExportPayload,
} from "../../peopleos/src/lib/reportExports";

function samplePayload(
  overrides: Partial<WorkforceReportExportPayload> = {},
): WorkforceReportExportPayload {
  return {
    organizationName: "Rekker Limited (Kenya)",
    audience: "board_executive",
    maskMode: "odpc_masked",
    includeCensusDirectory: true,
    includeSalaryTotals: false,
    generatedAtIso: "2026-12-12T06:00:00.000Z",
    totalEmployees: 10,
    activeEmployees: 8,
    latestPayrollPeriod: "March 2026",
    latestPayrollGrossKes: 2158000,
    departments: [
      {
        code: "MFG",
        name: "Formulation & Filling",
        location: "Nairobi Production Facility",
        headcount: 3,
        budgetedPositions: 15,
      },
      {
        code: "FIN",
        name: "Finance & Supply Chain",
        location: "Westlands Commercial Office",
        headcount: 1,
        budgetedPositions: 5,
      },
    ],
    metricsCatalog: [
      {
        id: "workforce_headcount_total",
        name: "Total Active & Onboarding Workforce",
        domain: "workforce",
        owner: "People Operations",
        unit: "count",
        minimumGroupSize: 3,
        authorizedForCaller: true,
      },
    ],
    selectedMetric: {
      id: "workforce_headcount_total",
      name: "Total Active & Onboarding Workforce",
      unit: "count",
      value: 10,
      suppressedSmallGroup: true,
      suppressionReason: "2 department group(s) below minimumGroupSize (3) suppressed.",
      asOf: "2026-12-12T06:00:00.000Z",
      rowCount: 10,
      sourceMode: "sandbox_demo",
    },
    casualAlerts: [
      {
        employeeNumber: "EMP-010",
        fullName: "Samuel Mwangi",
        location: "Nairobi Production Facility",
        startDate: "2026-08-01",
        continuousDays: 82,
        daysTo90Threshold: 8,
        severity: "approaching",
        statutoryNote: "Review ahead of 90-day conversion.",
      },
    ],
    employees: [
      {
        employeeNumber: "EMP-001",
        firstName: "Achieng",
        lastName: "Odhiambo",
        jobTitle: "Plant Operations Lead",
        departmentName: "Formulation & Filling",
        location: "Nairobi Production Facility",
        status: "active",
        employmentType: "permanent",
        startDate: "2024-02-01",
      },
    ],
    ...overrides,
  };
}

describe("Workforce Report PDF / Excel / CSV Export Formatting Logic", () => {
  test("formatNairobiTimestamp formats EAT (UTC+3) deterministically", () => {
    const eat = formatNairobiTimestamp("2026-12-12T06:00:00.000Z");
    assert.match(eat, /EAT \(UTC\+3\)/);
    assert.match(eat, /09:00/);
  });

  test("buildExportFilename emits clean date-stamped filenames for pdf, xlsx, and csv", () => {
    assert.equal(
      buildExportFilename("pdf", "odpc_masked", "2026-12-12T06:00:00.000Z"),
      "rekker_workforce_analytics_odpc_masked_2026-12-12.pdf",
    );
    assert.equal(
      buildExportFilename("xlsx", "standard_hr", "2026-12-12T06:00:00.000Z"),
      "rekker_workforce_analytics_standard_2026-12-12.xlsx",
    );
    assert.equal(
      buildExportFilename("csv", "odpc_masked", "2026-12-12T06:00:00.000Z"),
      "rekker_workforce_census_odpc_masked_2026-12-12.csv",
    );
  });

  test("buildNormalizedReportTables enforces ODPC individual masking and payroll redaction when configured", () => {
    const maskedTables = buildNormalizedReportTables(samplePayload());
    assert.equal(maskedTables.censusRows[0]?.personnel, "EMP-001 [ODPC Masked]");
    assert.equal(maskedTables.casualAlertRows[0]?.personnel, "EMP-010 [ODPC Masked]");

    const payrollRow = maskedTables.summaryRows.find(
      ([label]) => label === "Latest Payroll Gross Run",
    );
    assert.equal(payrollRow?.[1], "Redacted by report scope");

    const mfgDept = maskedTables.departmentRows.find((d) => d.code === "MFG");
    assert.equal(mfgDept?.variance, -12);
    assert.equal(mfgDept?.utilizationPct, 20);
  });

  test("buildNormalizedReportTables includes full names and payroll totals in standard_hr mode", () => {
    const stdTables = buildNormalizedReportTables(
      samplePayload({
        audience: "internal_hr_review",
        maskMode: "standard_hr",
        includeSalaryTotals: true,
        includeCensusDirectory: false,
      }),
    );

    assert.equal(stdTables.casualAlertRows[0]?.personnel, "Samuel Mwangi");
    assert.equal(stdTables.censusRows.length, 0);

    const payrollRow = stdTables.summaryRows.find(
      ([label]) => label === "Latest Payroll Gross Run",
    );
    assert.match(payrollRow?.[1] ?? "", /KES 2,158,000/);
  });
});
