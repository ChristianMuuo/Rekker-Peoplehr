import { Router, type IRouter, type Request, type Response } from "express";
import { recordAuditEvent } from "../lib/auditService";
import { PERMISSIONS } from "../lib/authorization";
import {
  evaluateReportExportReadiness,
  REPORT_EXPORT_AUDIENCES,
  REPORT_EXPORT_FORMATS,
  ReportDecisionsError,
  type ReportExportAudience,
  type ReportExportFormat,
} from "../lib/reportExportDecisions";
import { requirePermission } from "../middlewares/peopleosAccess";
import { listOshIncidents } from "../services/brandAndOshService";
import { getEmployeeCompletenessForOrg } from "../services/employeeMasterService";
import { DEMO_DEPARTMENTS_LIST, DEMO_EMPLOYEES_LIST } from "./peopleos";

const router: IRouter = Router();

interface ExportReadinessParsedBody {
  audience: ReportExportAudience;
  exportFormat: ReportExportFormat;
  includeCensusDirectory: boolean;
  includeSalaryTotals: boolean;
  maskIndividualNames: boolean;
  suppressedSmallGroupsCount?: number;
}

function parseExportReadinessBody(
  body: unknown,
): { ok: true; data: ExportReadinessParsedBody } | { ok: false; error: string } {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;

  const audience =
    raw.audience === undefined
      ? "internal_hr_review"
      : typeof raw.audience === "string" &&
          (REPORT_EXPORT_AUDIENCES as readonly string[]).includes(raw.audience)
        ? (raw.audience as ReportExportAudience)
        : null;

  if (!audience) {
    return {
      ok: false,
      error: `Invalid audience. Expected one of: ${REPORT_EXPORT_AUDIENCES.join(", ")}.`,
    };
  }

  const exportFormat =
    raw.exportFormat === undefined
      ? "pdf"
      : typeof raw.exportFormat === "string" &&
          (REPORT_EXPORT_FORMATS as readonly string[]).includes(raw.exportFormat)
        ? (raw.exportFormat as ReportExportFormat)
        : null;

  if (!exportFormat) {
    return {
      ok: false,
      error: `Invalid exportFormat. Expected one of: ${REPORT_EXPORT_FORMATS.join(", ")}.`,
    };
  }

  let suppressedSmallGroupsCount: number | undefined;
  if (raw.suppressedSmallGroupsCount !== undefined) {
    const n = Number(raw.suppressedSmallGroupsCount);
    if (!Number.isInteger(n) || n < 0 || n > 500) {
      return {
        ok: false,
        error: "suppressedSmallGroupsCount must be an integer between 0 and 500.",
      };
    }
    suppressedSmallGroupsCount = n;
  }

  return {
    ok: true,
    data: {
      audience,
      exportFormat,
      includeCensusDirectory:
        raw.includeCensusDirectory === undefined ? true : Boolean(raw.includeCensusDirectory),
      includeSalaryTotals:
        raw.includeSalaryTotals === undefined ? true : Boolean(raw.includeSalaryTotals),
      maskIndividualNames:
        raw.maskIndividualNames === undefined ? false : Boolean(raw.maskIndividualNames),
      suppressedSmallGroupsCount,
    },
  };
}

interface ExportAuditParsedBody {
  format: "pdf" | "xlsx" | "csv";
  maskMode: "odpc_masked" | "standard_hr";
  rowCount: number;
  sections: string[];
}

function parseExportAuditBody(
  body: unknown,
): { ok: true; data: ExportAuditParsedBody } | { ok: false; error: string } {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;

  if (raw.format !== "pdf" && raw.format !== "xlsx" && raw.format !== "csv") {
    return { ok: false, error: "Invalid format. Expected 'pdf', 'xlsx', or 'csv'." };
  }
  if (raw.maskMode !== "odpc_masked" && raw.maskMode !== "standard_hr") {
    return { ok: false, error: "Invalid maskMode. Expected 'odpc_masked' or 'standard_hr'." };
  }
  const rowCount = Number(raw.rowCount);
  if (!Number.isInteger(rowCount) || rowCount < 0 || rowCount > 50000) {
    return { ok: false, error: "rowCount must be an integer between 0 and 50000." };
  }

  const sections = Array.isArray(raw.sections)
    ? raw.sections
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 80))
        .slice(0, 20)
    : [];

  return {
    ok: true,
    data: {
      format: raw.format,
      maskMode: raw.maskMode,
      rowCount,
      sections,
    },
  };
}

async function computeAnonymizedWorkforceMetrics(
  organizationId: string,
  callerUserId: string,
  suppressedSmallGroupsCountOverride?: number,
) {
  const nonFormer = DEMO_EMPLOYEES_LIST.filter((e) => e.status !== "former");
  const activeCount = nonFormer.filter((e) => e.status === "active").length;
  const overCapacityDepts = DEMO_DEPARTMENTS_LIST.filter(
    (d) => d.headcount > d.budgetedPositions,
  ).length;

  const todayMs = Date.now();
  const casuals = nonFormer.filter((e) => e.employmentType === "casual");
  let casualOver75 = 0;
  let casualOver90 = 0;
  for (const c of casuals) {
    const days = Math.floor(
      (todayMs - new Date(String(c.startDate)).getTime()) / 86_400_000,
    );
    if (days >= 75) casualOver75 += 1;
    if (days >= 90) casualOver90 += 1;
  }

  const completenessRows = await getEmployeeCompletenessForOrg(
    organizationId,
    DEMO_EMPLOYEES_LIST,
  );
  const section10CompletenessPct =
    completenessRows.length > 0
      ? Math.round(
          (completenessRows.reduce((sum, r) => sum + r.scorePercent, 0) /
            completenessRows.length) *
            10,
        ) / 10
      : 100;

  const openOshIncidentsCount = listOshIncidents({
    organizationId,
    canReadAll: true,
    viewerUserId: callerUserId,
    viewerEmployeeId: null,
  }).filter((inc) => inc.status !== "closed").length;

  const suppressedGroupsAuto = DEMO_DEPARTMENTS_LIST.filter(
    (d) => d.headcount > 0 && d.headcount < 3,
  ).length;

  return {
    totalEmployees: nonFormer.length,
    activeEmployees: activeCount,
    departmentCount: DEMO_DEPARTMENTS_LIST.length,
    overCapacityDepartmentsCount: overCapacityDepts,
    casualAlertsOver75Days: casualOver75,
    casualOverdue90Days: casualOver90,
    suppressedSmallGroupsCount:
      suppressedSmallGroupsCountOverride ?? suppressedGroupsAuto,
    section10CompletenessPct,
    openOshIncidentsCount,
  };
}

// POST /api/reports/export-readiness - Calibrated Gemini Decisions compliance & masking triage
router.post("/reports/export-readiness", async (req: Request, res: Response) => {
  const membership = await requirePermission(req, res, PERMISSIONS.METRICS_READ);
  if (!membership) return;

  const parsed = parseExportReadinessBody(req.body);
  if (!parsed.ok) {
    res.status(400).json({
      error: parsed.error,
      code: "INVALID_EXPORT_READINESS_INPUT",
      correlationId: req.correlationId,
    });
    return;
  }

  const metrics = await computeAnonymizedWorkforceMetrics(
    membership.organizationId,
    membership.userId,
    parsed.data.suppressedSmallGroupsCount,
  );

  try {
    const result = await evaluateReportExportReadiness({
      audience: parsed.data.audience,
      exportFormat: parsed.data.exportFormat,
      includeCensusDirectory: parsed.data.includeCensusDirectory,
      includeSalaryTotals: parsed.data.includeSalaryTotals,
      maskIndividualNames: parsed.data.maskIndividualNames,
      callerRole: membership.role,
      metrics,
    });

    await recordAuditEvent({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actor: membership.role,
      action: "WORKFORCE_REPORT_READINESS_CHECK",
      targetType: "workforce_report",
      targetId: parsed.data.exportFormat,
      summary: `Evaluated ${parsed.data.exportFormat.toUpperCase()} readiness for '${parsed.data.audience}' -> tier=${result.evaluation.recommendedDistributionTier.choice}, risk=${result.evaluation.complianceRiskRubric.score.toFixed(2)}.`,
      correlationId: req.correlationId,
      isDemo: !process.env.DATABASE_URL,
    });

    res.json(result);
  } catch (err) {
    if (err instanceof ReportDecisionsError) {
      res.status(err.status).json({
        error: err.message,
        code: err.code,
        correlationId: req.correlationId,
      });
      return;
    }
    const msg =
      err instanceof Error ? err.message : "Failed to evaluate report export readiness.";
    res.status(502).json({
      error: msg,
      code: "EXPORT_READINESS_EVALUATION_FAILED",
      correlationId: req.correlationId,
    });
  }
});

// POST /api/reports/export-audit - Immutable audit trail for PDF / Excel / CSV workforce exports
router.post("/reports/export-audit", async (req: Request, res: Response) => {
  const membership = await requirePermission(req, res, PERMISSIONS.METRICS_READ);
  if (!membership) return;

  const parsed = parseExportAuditBody(req.body);
  if (!parsed.ok) {
    res.status(400).json({
      error: parsed.error,
      code: "INVALID_EXPORT_AUDIT_PAYLOAD",
      correlationId: req.correlationId,
    });
    return;
  }

  const entry = await recordAuditEvent({
    organizationId: membership.organizationId,
    actorUserId: membership.userId,
    actor: membership.role,
    action: "WORKFORCE_REPORT_EXPORTED",
    targetType: "workforce_report",
    targetId: parsed.data.format,
    summary: `Exported workforce analytics report (${parsed.data.format.toUpperCase()}, ${parsed.data.maskMode}, ${parsed.data.rowCount} census rows).`,
    afterJson: {
      format: parsed.data.format,
      maskMode: parsed.data.maskMode,
      rowCount: parsed.data.rowCount,
      sections: parsed.data.sections,
    },
    correlationId: req.correlationId,
    isDemo: !process.env.DATABASE_URL,
  });

  res.status(201).json({
    recorded: true,
    auditId: entry ? entry.id : null,
    occurredAt: entry ? entry.occurredAt : new Date().toISOString(),
  });
});

export default router;
