import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { handleFallbackApi } from "../../../lib/api-client-react/src/fallback-store";

describe("Static Vercel Fallback Store Coverage", () => {
  test("returns complete /leave calendar, ledger, statutory reference, and request preview structures", () => {
    const calendar = handleFallbackApi("/api/leave/calendar?month=2026-05&viewMode=org", "GET");
    assert.equal(calendar.workCalendar.timezone, "Africa/Nairobi");
    assert.equal(typeof calendar.summary.totalEmployeesOnLeave, "number");
    assert.equal(typeof calendar.summary.approvedCount, "number");
    assert.equal(typeof calendar.summary.pendingCount, "number");
    assert.equal(typeof calendar.summary.holidaysCount, "number");
    assert.ok(Array.isArray(calendar.entries));
    assert.ok(Array.isArray(calendar.holidays));
    assert.ok(calendar.holidays.some((h: { date: string }) => h.date === "2026-05-01"));

    const ledger = handleFallbackApi("/api/leave/ledger?leaveYear=2026&limit=25", "GET");
    assert.ok(Array.isArray(ledger.items));
    assert.ok(ledger.items.length > 0);

    const statutoryRef = handleFallbackApi("/api/leave/statutory-reference", "GET");
    assert.equal(statutoryRef.primaryStatute, "Employment Act 2007 (Cap 226)");
    assert.ok(Array.isArray(statutoryRef.configuredPolicyChecks));
    assert.ok(statutoryRef.configuredPolicyChecks.every((c: { compliant: boolean }) => c.compliant));

    const preview = handleFallbackApi("/api/leave/requests/preview", "POST", {
      employeeId: "10000000-0000-4000-8000-000000000001",
      leaveType: "annual",
      startDate: "2026-05-01",
      endDate: "2026-05-04",
      halfDay: "none",
    });
    assert.equal(preview.workingDays, 1);
    assert.equal(preview.excludedHolidayCount, 1);
    assert.equal(typeof preview.hasOverlap, "boolean");
    assert.ok(preview.recommendation);
  });

  test("returns complete governance, payroll integrity, setup wizard, metrics, ERP, and inbox payloads", () => {
    const permissions = handleFallbackApi("/api/auth/permissions", "GET");
    assert.equal(permissions.role, "hr_admin");
    assert.equal(permissions.defaultScope, "organization");
    assert.ok(Array.isArray(permissions.permissions) && permissions.permissions.length > 5);

    const delegations = handleFallbackApi("/api/me/delegations", "GET");
    assert.ok(Array.isArray(delegations.granted));
    assert.ok(Array.isArray(delegations.received));

    const accessReport = handleFallbackApi("/api/admin/access-report", "GET");
    assert.ok(Array.isArray(accessReport.roles) && accessReport.roles.length > 0);
    assert.ok(Array.isArray(accessReport.sodConflictRules) && accessReport.sodConflictRules.length > 0);
    assert.ok(Array.isArray(accessReport.activeDelegations));

    const auditVerify = handleFallbackApi("/api/admin/audit/verify", "GET");
    assert.equal(auditVerify.valid, true);
    assert.ok(Array.isArray(auditVerify.recentChain));

    const sensitive = handleFallbackApi("/api/admin/sensitive-access", "GET");
    assert.ok(Array.isArray(sensitive.items));

    const setup = handleFallbackApi("/api/setup/status", "GET");
    assert.ok(Array.isArray(setup.steps) && setup.steps.length > 0);
    assert.ok(setup.steps.every((s: { checks: unknown[] }) => Array.isArray(s.checks)));

    const catalog = handleFallbackApi("/api/metrics/catalog", "GET");
    assert.ok(Array.isArray(catalog.items) && catalog.items.length > 0);

    const metric = handleFallbackApi("/api/metrics/compute/workforce_headcount_total", "GET");
    assert.equal(metric.definition.id, "workforce_headcount_total");
    assert.equal(typeof metric.value, "number");
    assert.ok(Array.isArray(metric.provenance.metricIds));

    const casuals = handleFallbackApi("/api/employees/casual-alerts?thresholdDays=75", "GET");
    assert.ok(Array.isArray(casuals.alerts));

    const readiness = handleFallbackApi("/api/reports/export-readiness", "POST", {
      audience: "executive_leadership",
      exportFormat: "pdf",
      maskIndividualNames: true,
    });
    assert.ok(readiness.evaluation.recommendedDistributionTier.choice);

    const exportAudit = handleFallbackApi("/api/reports/export-audit", "POST", { format: "pdf" });
    assert.equal(exportAudit.recorded, true);

    const integrity = handleFallbackApi("/api/payroll/runs/run_2026_03/integrity-check", "GET");
    assert.equal(integrity.passed, true);
    assert.ok(Array.isArray(integrity.issues));

    const brands = handleFallbackApi("/api/workforce-erp/brands", "GET");
    assert.ok(Array.isArray(brands.items) && brands.items.length >= 4);
    assert.equal(brands.costAllocation.exactReconciled, true);

    const osh = handleFallbackApi("/api/workforce-erp/osh", "GET");
    assert.ok(Array.isArray(osh.items) && osh.items.length > 0);

    const inbox = handleFallbackApi("/api/approvals/inbox", "GET");
    assert.ok(Array.isArray(inbox.items));

    const mlModels = handleFallbackApi("/api/ml/models", "GET");
    assert.ok(Array.isArray(mlModels.models) && mlModels.models.length > 0);

    const mlOverview = handleFallbackApi("/api/ml/overview", "GET");
    assert.ok(mlOverview.models && typeof mlOverview.models === "object");

    const mlPred = handleFallbackApi("/api/ml/predict/attrition", "POST", {});
    assert.equal(mlPred.taskType, "attrition");
    assert.ok(Array.isArray(mlPred.predictions) && mlPred.predictions.length > 0);
  });
});
