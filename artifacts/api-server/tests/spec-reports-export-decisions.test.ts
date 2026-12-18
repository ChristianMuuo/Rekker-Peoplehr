import { describe, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../src/app";
import {
  buildReportReadinessDecisionRequest,
  COMPLIANCE_RISK_RUBRIC,
  DISTRIBUTION_TIER_CRITERIA,
  evaluateReportExportReadiness,
  parseReportReadinessDecisionResponse,
  ReportDecisionsError,
  sanitizeExportSnapshotForDecisions,
  type ReportDecisionClient,
} from "../src/lib/reportExportDecisions";
import {
  PEOPLEOS_ORGANIZATION_ID,
  PEOPLEOS_ROLES,
} from "../src/middlewares/peopleosAccess";

async function withServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Workforce Analytics Export & Gemini Decisions Readiness API", () => {
  test("sanitizeExportSnapshotForDecisions strips all employee PII and keeps strictly aggregated stats", () => {
    const snapshot = sanitizeExportSnapshotForDecisions(
      {
        audience: "board_executive",
        exportFormat: "pdf",
        includeCensusDirectory: true,
        includeSalaryTotals: false,
        maskIndividualNames: true,
        callerRole: "read_only_executive",
        metrics: {
          totalEmployees: 42,
          activeEmployees: 39,
          departmentCount: 5,
          overCapacityDepartmentsCount: 1,
          casualAlertsOver75Days: 2,
          casualOverdue90Days: 0,
          suppressedSmallGroupsCount: 2,
          section10CompletenessPct: 94.56,
          openOshIncidentsCount: 1,
        },
        // Accidental sensitive fields injected into untrusted payload
        kraPin: "A012345678Z",
        nationalId: "28199402",
        employees: [{ fullName: "Jane Doe", salary: 120000 }],
      },
      "2026-12-12T06:00:00.000Z",
    );

    const serialized = JSON.stringify(snapshot);
    assert.ok(!serialized.includes("A012345678Z"));
    assert.ok(!serialized.includes("28199402"));
    assert.ok(!serialized.includes("Jane Doe"));
    assert.ok(!serialized.includes("employees\""));
    assert.equal(snapshot.metrics.totalEmployees, 42);
    assert.equal(snapshot.metrics.section10CompletenessPct, 94.6);
    assert.equal(snapshot.evaluatedAtUtc, "2026-12-12T06:00:00.000Z");
  });

  test("buildReportReadinessDecisionRequest configures gemini-decision-1, alphabetical choice keys, and lowest-first rubric", () => {
    const snapshot = sanitizeExportSnapshotForDecisions(
      {
        audience: "regulatory_audit",
        exportFormat: "xlsx",
        includeCensusDirectory: true,
        includeSalaryTotals: true,
        maskIndividualNames: true,
        callerRole: "auditor",
        metrics: {
          totalEmployees: 12,
          activeEmployees: 10,
          departmentCount: 5,
          overCapacityDepartmentsCount: 0,
          casualAlertsOver75Days: 1,
          casualOverdue90Days: 0,
          suppressedSmallGroupsCount: 2,
          section10CompletenessPct: 92,
          openOshIncidentsCount: 1,
        },
      },
      "2026-12-12T06:00:00.000Z",
    );

    const req = buildReportReadinessDecisionRequest(snapshot);
    assert.equal(req.model, "gemini-decision-1");
    assert.equal(req.input.length, 1);
    assert.equal(req.input[0]?.type, "text");
    assert.equal(typeof req.input[0]?.text, "string");

    const choiceKeys = Object.keys(DISTRIBUTION_TIER_CRITERIA);
    const sortedKeys = [...choiceKeys].sort();
    assert.deepEqual(choiceKeys, sortedKeys);
    assert.ok(choiceKeys.includes("other"));

    assert.equal(COMPLIANCE_RISK_RUBRIC.length, 4);
    assert.match(COMPLIANCE_RISK_RUBRIC[0]!, /^Low risk:/);
    assert.match(COMPLIANCE_RISK_RUBRIC[3]!, /^Critical risk:/);

    assert.equal(req.questions.requires_odpc_masking.type, "noul");
    assert.equal(req.questions.requires_statutory_escalation.type, "noul");
    assert.equal(req.questions.recommended_distribution_tier.type, "choice");
    assert.equal(req.questions.export_compliance_risk_rubric.type, "score");
  });

  test("evaluateReportExportReadiness parses calibrated noul, choice, and score responses cleanly", async () => {
    let capturedParams: Record<string, unknown> | null = null;
    const mockClient: ReportDecisionClient = {
      decisions: {
        async create(params) {
          capturedParams = params;
          return {
            answers: {
              requires_odpc_masking: { type: "noul", noul: 0.91, confidence: 0.91 },
              requires_statutory_escalation: { type: "noul", noul: 0.64, confidence: 0.64 },
              recommended_distribution_tier: {
                type: "choice",
                choice: "board_executive_summary",
                confidence: 0.84,
                probabilities: {
                  board_executive_summary: 0.84,
                  statutory_compliance_pack: 0.11,
                  department_ops_pack: 0.03,
                  hr_internal_restricted: 0.01,
                  other: 0.01,
                },
              },
              export_compliance_risk_rubric: {
                type: "score",
                score: 1.45,
                confidence: 0.72,
                legend: {
                  "0": COMPLIANCE_RISK_RUBRIC[0]!,
                  "1": COMPLIANCE_RISK_RUBRIC[1]!,
                  "2": COMPLIANCE_RISK_RUBRIC[2]!,
                  "3": COMPLIANCE_RISK_RUBRIC[3]!,
                },
                probabilities: { "0": 0.08, "1": 0.45, "2": 0.41, "3": 0.06 },
              },
            },
            usage: { total_output_tokens: 0 },
          };
        },
      },
    };

    const { evaluation } = await evaluateReportExportReadiness(
      {
        audience: "board_executive",
        exportFormat: "bundle",
        includeCensusDirectory: true,
        includeSalaryTotals: false,
        maskIndividualNames: false,
        callerRole: "hr_admin",
        metrics: {
          totalEmployees: 12,
          activeEmployees: 11,
          departmentCount: 5,
          overCapacityDepartmentsCount: 0,
          casualAlertsOver75Days: 2,
          casualOverdue90Days: 0,
          suppressedSmallGroupsCount: 2,
          section10CompletenessPct: 88,
          openOshIncidentsCount: 1,
        },
      },
      mockClient,
    );

    assert.equal(capturedParams?.model, "gemini-decision-1");
    assert.equal(evaluation.totalOutputTokens, 0);
    assert.equal(evaluation.requiresOdpcMasking.flagged, true);
    assert.equal(evaluation.requiresOdpcMasking.probability, 0.91);
    assert.equal(evaluation.requiresStatutoryEscalation.flagged, true);
    assert.equal(evaluation.recommendedDistributionTier.choice, "board_executive_summary");
    assert.equal(evaluation.complianceRiskRubric.score, 1.45);
    assert.equal(evaluation.complianceRiskRubric.topLevelIndex, 1);
  });

  test("parseReportReadinessDecisionResponse fails loudly when Gemini Decisions blocks or omits answers", () => {
    assert.throws(
      () =>
        parseReportReadinessDecisionResponse({
          prompt_feedback: {
            block_reason: "safety",
            block_reason_message: "Input rejected by safety policy.",
          },
        }),
      (err: unknown) =>
        err instanceof ReportDecisionsError &&
        err.status === 400 &&
        err.code === "GEMINI_DECISIONS_BLOCKED",
    );

    assert.throws(
      () => parseReportReadinessDecisionResponse({ answers: {} }),
      (err: unknown) =>
        err instanceof ReportDecisionsError &&
        err.status === 502 &&
        err.code === "GEMINI_DECISIONS_MALFORMED",
    );
  });

  test("POST /api/reports/export-readiness & /export-audit enforce auth, validate input, fail loudly without key, and log audits", async () => {
    const hrHeaders = {
      "content-type": "application/json",
      "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
      "x-peopleos-user-id": "user_reports_hr_01",
      "x-peopleos-role": PEOPLEOS_ROLES.hrAdmin,
    };

    const previousGeminiKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      await withServer(async (baseUrl) => {
        // Signed-out caller gets 401
        const unauthRes = await fetch(`${baseUrl}/api/reports/export-readiness`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-peopleos-auth": "signed-out",
          },
          body: JSON.stringify({ audience: "board_executive", exportFormat: "pdf" }),
        });
        assert.equal(unauthRes.status, 401);

        // Invalid payload gets 400
        const badRes = await fetch(`${baseUrl}/api/reports/export-readiness`, {
          method: "POST",
          headers: hrHeaders,
          body: JSON.stringify({ audience: "invalid_audience", exportFormat: "docx" }),
        });
        assert.equal(badRes.status, 400);

        // Missing GEMINI_API_KEY propagates 503 explicitly — never returns simulated decision scores
        const noKeyRes = await fetch(`${baseUrl}/api/reports/export-readiness`, {
          method: "POST",
          headers: hrHeaders,
          body: JSON.stringify({
            audience: "board_executive",
            exportFormat: "pdf",
            includeCensusDirectory: true,
            includeSalaryTotals: false,
            maskIndividualNames: true,
          }),
        });
        assert.equal(noKeyRes.status, 503);
        const noKeyBody = (await noKeyRes.json()) as { error: string; code: string };
        assert.equal(noKeyBody.code, "GEMINI_API_KEY_MISSING");
        assert.match(noKeyBody.error, /GEMINI_API_KEY/);

        // Audit logging for direct PDF & Excel downloads succeeds
        const auditRes = await fetch(`${baseUrl}/api/reports/export-audit`, {
          method: "POST",
          headers: hrHeaders,
          body: JSON.stringify({
            format: "xlsx",
            maskMode: "odpc_masked",
            rowCount: 12,
            sections: ["Executive Summary", "Department Capacity", "Workforce Census"],
          }),
        });
        assert.equal(auditRes.status, 201);
        const auditBody = (await auditRes.json()) as { recorded: boolean; auditId: string };
        assert.equal(auditBody.recorded, true);
        assert.ok(auditBody.auditId.startsWith("audit-"));
      });
    } finally {
      if (previousGeminiKey !== undefined) {
        process.env.GEMINI_API_KEY = previousGeminiKey;
      } else {
        delete process.env.GEMINI_API_KEY;
      }
    }
  });
});
