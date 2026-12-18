import { GoogleGenAI } from "@google/genai";

export const REPORT_EXPORT_AUDIENCES = [
  "board_executive",
  "regulatory_audit",
  "department_operations",
  "internal_hr_review",
] as const;

export type ReportExportAudience = (typeof REPORT_EXPORT_AUDIENCES)[number];

export const REPORT_EXPORT_FORMATS = ["pdf", "xlsx", "bundle"] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];

export interface ReportAggregateMetrics {
  totalEmployees: number;
  activeEmployees: number;
  departmentCount: number;
  overCapacityDepartmentsCount: number;
  casualAlertsOver75Days: number;
  casualOverdue90Days: number;
  suppressedSmallGroupsCount: number;
  section10CompletenessPct: number | null;
  openOshIncidentsCount: number;
}

export interface ReportReadinessInput {
  audience: ReportExportAudience;
  exportFormat: ReportExportFormat;
  includeCensusDirectory: boolean;
  includeSalaryTotals: boolean;
  maskIndividualNames: boolean;
  callerRole: string;
  metrics: ReportAggregateMetrics;
  // Optional extra object fields passed in untrusted bodies are explicitly ignored by sanitizer
  [extraKey: string]: unknown;
}

export interface AnonymizedReportReadinessSnapshot {
  audience: ReportExportAudience;
  exportFormat: ReportExportFormat;
  includeCensusDirectory: boolean;
  includeSalaryTotals: boolean;
  maskIndividualNames: boolean;
  callerRole: string;
  metrics: ReportAggregateMetrics;
  evaluatedAtUtc: string;
}

export const DISTRIBUTION_TIER_CRITERIA: Record<string, string> = {
  board_executive_summary:
    "Aggregate KPIs and anonymized headcount summaries suitable for board or executive observers with ODPC individual masking active.",
  department_ops_pack:
    "Operational headcount, capacity utilization, and shift coverage breakdowns intended for division managers without payroll PII.",
  hr_internal_restricted:
    "Full HR People Operations dataset including unmasked directory or casual-conversion follow-up restricted to authorized HR & Finance roles.",
  other:
    "Any export scope that does not fit standard executive, departmental, HR internal, or statutory audit distribution tiers.",
  statutory_compliance_pack:
    "Compliance-focused package emphasizing Kenya Employment Act section 10, section 37 casual alerts, OSH status, and ODPC audit readiness.",
};

export const COMPLIANCE_RISK_RUBRIC: readonly string[] = [
  "Low risk: aggregated metrics only, high section 10 completeness, zero casual >=75d flags, and ODPC masking satisfied for audience.",
  "Moderate risk: minor departmental capacity variance or masked subgroups with zero overdue >=90d casual conversions or unmasked external exposure.",
  "Elevated risk: active Employment Act section 37 casual >=75d alerts, partial section 10 completeness gaps, or unmasked census shared outside HR.",
  "Critical risk: overdue >=90d casual conversion exposure or unmasked census and salary totals prepared for non-HR or external audience requiring immediate remediation.",
];

export interface ReportDecisionClient {
  decisions: {
    create(params: Record<string, unknown>): Promise<unknown>;
  };
}

export class ReportDecisionsError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ReportDecisionsError";
    this.status = status;
    this.code = code;
  }
}

export interface NoulDecisionOutcome {
  probability: number;
  confidence: number;
  flagged: boolean;
}

export interface ChoiceDecisionOutcome {
  choice: string;
  confidence: number;
  probabilities: Record<string, number>;
}

export interface ScoreDecisionOutcome {
  score: number;
  normalizedScore: number;
  confidence: number;
  topLevelIndex: number;
  topLevelLabel: string;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
}

export interface ReportReadinessEvaluation {
  model: "gemini-decision-1";
  totalOutputTokens: 0;
  requiresOdpcMasking: NoulDecisionOutcome;
  requiresStatutoryEscalation: NoulDecisionOutcome;
  recommendedDistributionTier: ChoiceDecisionOutcome;
  complianceRiskRubric: ScoreDecisionOutcome;
}

function clampCount(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

function clampPct(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" && Number.isFinite(value) ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

/**
 * Strips all employee-level PII (names, KRA PINs, National IDs, emails, phones, individual salaries)
 * so only aggregate statistics and export configuration metadata are serialized for Gemini Decisions.
 */
export function sanitizeExportSnapshotForDecisions(
  input: ReportReadinessInput,
  nowIso: string = new Date().toISOString(),
): AnonymizedReportReadinessSnapshot {
  const safeRole = String(input.callerRole || "unknown")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64) || "unknown";

  return {
    audience: REPORT_EXPORT_AUDIENCES.includes(input.audience)
      ? input.audience
      : "internal_hr_review",
    exportFormat: REPORT_EXPORT_FORMATS.includes(input.exportFormat)
      ? input.exportFormat
      : "pdf",
    includeCensusDirectory: Boolean(input.includeCensusDirectory),
    includeSalaryTotals: Boolean(input.includeSalaryTotals),
    maskIndividualNames: Boolean(input.maskIndividualNames),
    callerRole: safeRole,
    metrics: {
      totalEmployees: clampCount(input.metrics.totalEmployees),
      activeEmployees: clampCount(input.metrics.activeEmployees),
      departmentCount: clampCount(input.metrics.departmentCount),
      overCapacityDepartmentsCount: clampCount(input.metrics.overCapacityDepartmentsCount),
      casualAlertsOver75Days: clampCount(input.metrics.casualAlertsOver75Days),
      casualOverdue90Days: clampCount(input.metrics.casualOverdue90Days),
      suppressedSmallGroupsCount: clampCount(input.metrics.suppressedSmallGroupsCount),
      section10CompletenessPct: clampPct(input.metrics.section10CompletenessPct),
      openOshIncidentsCount: clampCount(input.metrics.openOshIncidentsCount),
    },
    evaluatedAtUtc: nowIso,
  };
}

export function buildReportReadinessDecisionRequest(
  snapshot: AnonymizedReportReadinessSnapshot,
) {
  return {
    model: "gemini-decision-1" as const,
    input: [
      {
        type: "text" as const,
        text: JSON.stringify(snapshot),
      },
    ],
    questions: {
      requires_odpc_masking: {
        type: "noul" as const,
        instructions:
          "Should individual employee names and small-group breakdowns in this workforce analytics export be masked under Kenya ODPC data minimization rules before release, given the audience, callerRole, includeCensusDirectory, includeSalaryTotals, maskIndividualNames, and suppressedSmallGroupsCount?",
        criteria: {
          true_description:
            "Export contains directory/census or small-group data for an external, board, or non-HR audience or currently unmasked small groups.",
          false_description:
            "Export already masks personal identifiers or contains only high-level aggregate metrics within authorized HR internal scope.",
        },
      },
      requires_statutory_escalation: {
        type: "noul" as const,
        instructions:
          "Does this workforce snapshot indicate statutory Kenya Employment Act urgency requiring HR Director or Legal escalation prior to report sign-off, based on casualAlertsOver75Days, casualOverdue90Days, section10CompletenessPct, and openOshIncidentsCount?",
        criteria: {
          true_description:
            "Casual workers >=75 or >=90 continuous days, material section 10 completeness deficits, or open OSH incidents require compliance escalation.",
          false_description:
            "No urgent Employment Act section 37 conversion deadlines or material statutory deficits appear in the snapshot.",
        },
      },
      recommended_distribution_tier: {
        type: "choice" as const,
        instructions:
          "Categorize the optimal distribution governance tier for this workforce analytics report export based on audience, exportFormat, callerRole, masking configuration, and statutory metrics.",
        criteria: DISTRIBUTION_TIER_CRITERIA,
      },
      export_compliance_risk_rubric: {
        type: "score" as const,
        instructions:
          "Rate the pre-export privacy and statutory compliance risk of this workforce analytics report package from lowest risk (index 0) to highest risk (index 3).",
        criteria: [...COMPLIANCE_RISK_RUBRIC],
      },
    },
  };
}

interface RawDecisionAnswer {
  type?: string;
  noul?: number;
  choice?: string;
  score?: number;
  confidence?: number;
  probabilities?: Record<string, number>;
  legend?: Record<string, string>;
}

interface RawDecisionResponse {
  answers?: Record<string, RawDecisionAnswer>;
  prompt_feedback?: {
    block_reason?: string;
    block_reason_message?: string;
  };
  usage?: {
    total_output_tokens?: number;
  };
}

export function parseReportReadinessDecisionResponse(
  raw: unknown,
): ReportReadinessEvaluation {
  const response = (raw ?? {}) as RawDecisionResponse;
  const answers = response.answers;

  if (!answers) {
    const blockReason = response.prompt_feedback?.block_reason;
    const blockMsg = response.prompt_feedback?.block_reason_message;
    throw new ReportDecisionsError(
      blockReason ? 400 : 502,
      blockReason ? "GEMINI_DECISIONS_BLOCKED" : "GEMINI_DECISIONS_EMPTY_RESPONSE",
      blockMsg ||
        (blockReason
          ? `Gemini Decisions blocked evaluation (${blockReason}).`
          : "Gemini Decisions returned no answers for report readiness evaluation."),
    );
  }

  const odpc = answers.requires_odpc_masking;
  const statutory = answers.requires_statutory_escalation;
  const tier = answers.recommended_distribution_tier;
  const rubric = answers.export_compliance_risk_rubric;

  if (
    odpc?.type !== "noul" ||
    typeof odpc.noul !== "number" ||
    typeof odpc.confidence !== "number" ||
    statutory?.type !== "noul" ||
    typeof statutory.noul !== "number" ||
    typeof statutory.confidence !== "number" ||
    tier?.type !== "choice" ||
    typeof tier.choice !== "string" ||
    typeof tier.confidence !== "number" ||
    rubric?.type !== "score" ||
    typeof rubric.score !== "number" ||
    typeof rubric.confidence !== "number"
  ) {
    throw new ReportDecisionsError(
      502,
      "GEMINI_DECISIONS_MALFORMED",
      "Gemini Decisions returned an incomplete or unexpected answer payload.",
    );
  }

  const rubricProbs = rubric.probabilities ?? {};
  const rubricLegend = rubric.legend ?? {};
  const sortedProbs = Object.entries(rubricProbs).sort(([, a], [, b]) => b - a);
  const topKey = sortedProbs[0]?.[0] ?? String(Math.round(rubric.score));
  const topLevelIndex = Number.parseInt(topKey, 10) || 0;
  const topLevelLabel =
    rubricLegend[topKey] ??
    COMPLIANCE_RISK_RUBRIC[topLevelIndex] ??
    "Unknown compliance tier";

  return {
    model: "gemini-decision-1",
    totalOutputTokens: 0,
    requiresOdpcMasking: {
      probability: odpc.noul,
      confidence: odpc.confidence,
      flagged: odpc.noul >= 0.5,
    },
    requiresStatutoryEscalation: {
      probability: statutory.noul,
      confidence: statutory.confidence,
      flagged: statutory.noul >= 0.5,
    },
    recommendedDistributionTier: {
      choice: tier.choice,
      confidence: tier.confidence,
      probabilities: tier.probabilities ?? {},
    },
    complianceRiskRubric: {
      score: rubric.score,
      normalizedScore:
        COMPLIANCE_RISK_RUBRIC.length > 1
          ? rubric.score / (COMPLIANCE_RISK_RUBRIC.length - 1)
          : 0,
      confidence: rubric.confidence,
      topLevelIndex,
      topLevelLabel,
      legend: rubricLegend,
      probabilities: rubricProbs,
    },
  };
}

let cachedDecisionsClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getDefaultDecisionsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new ReportDecisionsError(
      503,
      "GEMINI_API_KEY_MISSING",
      "GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY to run calibrated Gemini Decisions report readiness scoring.",
    );
  }

  if (!cachedDecisionsClient || cachedApiKey !== apiKey) {
    cachedDecisionsClient = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    cachedApiKey = apiKey;
  }

  return cachedDecisionsClient;
}

export async function evaluateReportExportReadiness(
  input: ReportReadinessInput,
  clientOverride?: ReportDecisionClient,
): Promise<{
  snapshot: AnonymizedReportReadinessSnapshot;
  evaluation: ReportReadinessEvaluation;
}> {
  const snapshot = sanitizeExportSnapshotForDecisions(input);
  const requestPayload = buildReportReadinessDecisionRequest(snapshot);
  const client = clientOverride ?? getDefaultDecisionsClient();

  try {
    const raw = await client.decisions.create(requestPayload);
    const evaluation = parseReportReadinessDecisionResponse(raw);
    return { snapshot, evaluation };
  } catch (err) {
    if (err instanceof ReportDecisionsError) {
      throw err;
    }
    const maybeStatus = (err as { status?: number })?.status;
    const status =
      typeof maybeStatus === "number" && maybeStatus >= 400 && maybeStatus < 600
        ? maybeStatus
        : 502;
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Gemini Decisions API request failed.";
    throw new ReportDecisionsError(
      status,
      "GEMINI_DECISIONS_REQUEST_FAILED",
      message,
    );
  }
}
