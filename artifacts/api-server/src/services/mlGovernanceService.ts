import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  aiToolAuditLogsTable,
  db,
  mlEvaluationResultsTable,
  mlModelRegistryTable,
  mlModelVersionsTable,
  type AiToolAuditLogRecord,
  type MlModelRegistryRecord,
  type MlModelVersionRecord,
} from "@workspace/db";
import { recordAuditEvent } from "../lib/auditService";

export interface SupportedMlModelDef {
  taskType: string;
  name: string;
  algorithm: string;
  featureSchemaVersion: string;
  description: string;
  metrics: Record<string, number | string>;
}

export const SUPPORTED_ML_MODELS: SupportedMlModelDef[] = [
  {
    taskType: "attrition",
    name: "Employee Attrition Predictor",
    algorithm: "XGBClassifier (Gradient Boosted Trees)",
    featureSchemaVersion: "1.2.0",
    description: "Evaluates tenure, compensation ratios, overtime, probation, and contract expiry windows.",
    metrics: {},
  },
  {
    taskType: "workforce_forecast",
    name: "Workforce Demand Forecaster",
    algorithm: "Scikit-learn Ridge Regression",
    featureSchemaVersion: "1.2.0",
    description: "Fits monthly headcount trend regression with 95% confidence intervals and budget gap estimation.",
    metrics: {},
  },
  {
    taskType: "candidate_match",
    name: "Candidate-Job Semantic Matcher",
    algorithm: "TF-IDF Vectorizer + Cosine Similarity",
    featureSchemaVersion: "1.2.0",
    description: "Scores candidate skills and experience against job criteria without protected attributes.",
    metrics: {},
  },
  {
    taskType: "payroll_anomalies",
    name: "Payroll Anomaly Detector",
    algorithm: "IsolationForest + Robust MAD Z-Score",
    featureSchemaVersion: "1.2.0",
    description: "Flags multi-variate outliers in gross salary, overtime spikes, and deduction ratios.",
    metrics: {},
  },
  {
    taskType: "attendance_anomalies",
    name: "Attendance Anomaly Detector",
    algorithm: "IsolationForest + Duplicate Event Rule",
    featureSchemaVersion: "1.2.0",
    description: "Detects duplicate punch events, late clock-ins, and abnormal overtime duration.",
    metrics: {},
  },
  {
    taskType: "skills_gap",
    name: "Competency Skills-Gap Matrix",
    algorithm: "Rule-Based Competency Vector Matching",
    featureSchemaVersion: "1.2.0",
    description: "Maps employee verified skills against departmental target requirements.",
    metrics: {},
  },
  {
    taskType: "sentiment",
    name: "Employee Sentiment & Burnout NLP",
    algorithm: "TF-IDF + LogisticRegression Classifier",
    featureSchemaVersion: "1.2.0",
    description: "Categorizes workplace feedback polarity and flags burnout signals from heavy overtime.",
    metrics: {},
  },
  {
    taskType: "performance_trends",
    name: "Performance OKR Momentum Analyzer",
    algorithm: "Statistical Z-Score & Distribution Quartiles",
    featureSchemaVersion: "1.2.0",
    description: "Calculates milestone completion velocity and flags off-track strategic objectives.",
    metrics: {},
  },
];

// In-memory fallback stores when DATABASE_URL is not set
const IN_MEMORY_MODEL_REGISTRY = new Map<string, any[]>();
const IN_MEMORY_TOOL_AUDITS: any[] = [];

/**
 * Initializes or returns the Model Registry for an organization
 */
export async function listRegisteredModels(organizationId: string) {
  if (!process.env.DATABASE_URL) {
    let list = IN_MEMORY_MODEL_REGISTRY.get(organizationId);
    if (!list) {
      list = SUPPORTED_ML_MODELS.map((m) => ({
        id: `mod_${m.taskType}`,
        organizationId,
        taskType: m.taskType,
        name: m.name,
        algorithm: m.algorithm,
        featureSchemaVersion: m.featureSchemaVersion,
        activeVersionId: "1.2.0",
        status: "awaiting_evaluation",
        description: m.description,
        latestMetrics: {},
        dataProvenance: "not_yet_evaluated",
        approvedByUserId: null as string | null,
        approvedAt: null as string | null,
        updatedAt: new Date().toISOString(),
      }));
      IN_MEMORY_MODEL_REGISTRY.set(organizationId, list);
    }
    return list;
  }

  // Database-backed registry
  let dbRows = await db
    .select()
    .from(mlModelRegistryTable)
    .where(eq(mlModelRegistryTable.organizationId, organizationId));

  if (dbRows.length === 0) {
    // Seed default models for organization
    for (const def of SUPPORTED_ML_MODELS) {
      const [created] = await db
        .insert(mlModelRegistryTable)
        .values({
          organizationId,
          taskType: def.taskType,
          name: def.name,
          algorithm: def.algorithm,
          featureSchemaVersion: def.featureSchemaVersion,
          activeVersionId: "1.2.0",
          status: "active",
          description: def.description,
        })
        .returning();

      if (created) {
        await db.insert(mlModelVersionsTable).values({
          modelRegistryId: created.id,
          organizationId,
          version: "1.2.0",
          featureSchemaVersion: def.featureSchemaVersion,
          algorithm: def.algorithm,
          metricsJson: JSON.stringify({}),
          dataProvenance: "not_yet_evaluated",
          status: "awaiting_evaluation",
          trainingSampleCount: 0,
          approvedByUserId: null,
          approvedAt: null,
          approvalComment: "Registered — awaiting real tenant evaluation run",
        });
      }
    }

    dbRows = await db
      .select()
      .from(mlModelRegistryTable)
      .where(eq(mlModelRegistryTable.organizationId, organizationId));
  }

  // Join versions
  const versions = await db
    .select()
    .from(mlModelVersionsTable)
    .where(eq(mlModelVersionsTable.organizationId, organizationId));

  return dbRows.map((r) => {
    const v = versions.find((ver) => ver.modelRegistryId === r.id);
    let parsedMetrics = {};
    try {
      if (v?.metricsJson) parsedMetrics = JSON.parse(v.metricsJson);
    } catch {}

    return {
      id: r.id,
      organizationId: r.organizationId,
      taskType: r.taskType,
      name: r.name,
      algorithm: r.algorithm,
      featureSchemaVersion: r.featureSchemaVersion,
      activeVersionId: r.activeVersionId || v?.version || "1.2.0",
      status: v?.status || r.status,
      description: r.description,
      latestMetrics: parsedMetrics,
      dataProvenance: v?.dataProvenance || "not_yet_evaluated",
      approvedByUserId: v?.approvedByUserId ?? null,
      approvedAt: v?.approvedAt?.toISOString() ?? null,
      updatedAt: r.updatedAt.toISOString(),
    };
  });
}

/**
 * Records genuine evaluation metrics from an executed Python ML run into the Model Registry.
 */
export async function recordModelEvaluation(params: {
  organizationId: string;
  taskType: string;
  metrics: Record<string, unknown>;
  dataProvenance: string;
  trainingSampleCount?: number;
}) {
  const { organizationId, taskType, metrics, dataProvenance, trainingSampleCount = 0 } = params;
  if (!metrics || Object.keys(metrics).length === 0) return;

  if (!process.env.DATABASE_URL) {
    const list = await listRegisteredModels(organizationId);
    const target = list.find((m) => m.taskType === taskType);
    if (!target) return;
    target.latestMetrics = metrics;
    target.dataProvenance = dataProvenance;
    if (target.status === "awaiting_evaluation") {
      target.status = "evaluated";
    }
    target.updatedAt = new Date().toISOString();
    return;
  }

  try {
    const [model] = await db
      .select()
      .from(mlModelRegistryTable)
      .where(
        and(
          eq(mlModelRegistryTable.organizationId, organizationId),
          eq(mlModelRegistryTable.taskType, taskType),
        ),
      )
      .limit(1);
    if (!model) return;

    const [versionRow] = await db
      .select()
      .from(mlModelVersionsTable)
      .where(
        and(
          eq(mlModelVersionsTable.organizationId, organizationId),
          eq(mlModelVersionsTable.modelRegistryId, model.id),
        ),
      )
      .limit(1);

    if (versionRow) {
      await db
        .update(mlModelVersionsTable)
        .set({
          metricsJson: JSON.stringify(metrics),
          dataProvenance,
          trainingSampleCount,
          status: versionRow.status === "awaiting_evaluation" ? "evaluated" : versionRow.status,
        })
        .where(eq(mlModelVersionsTable.id, versionRow.id));

      const entries = Object.entries(metrics).filter(
        ([, val]) => typeof val === "number" || typeof val === "string",
      );
      for (const [metricName, val] of entries) {
        await db.insert(mlEvaluationResultsTable).values({
          organizationId,
          modelVersionId: versionRow.id,
          taskType,
          metricName,
          metricValue: String(val),
          evaluationDatasetRef: dataProvenance,
          isSyntheticBenchmark: dataProvenance === "synthetic_development_fixture",
        });
      }
    }
  } catch (err) {
    console.warn("Failed to record ML model evaluation:", err);
  }
}

/**
 * Human approval of a model version
 */
export async function approveModelVersion(params: {
  organizationId: string;
  modelIdOrTask: string;
  approverUserId: string;
  comment?: string;
}) {
  const { organizationId, modelIdOrTask, approverUserId, comment } = params;

  if (!process.env.DATABASE_URL) {
    const list = await listRegisteredModels(organizationId);
    const model = list.find((m) => m.id === modelIdOrTask || m.taskType === modelIdOrTask);
    if (!model) return null;

    model.status = "approved";
    model.approvedByUserId = approverUserId;
    model.approvedAt = new Date().toISOString();
    model.approvalComment = comment || "Approved by HR Admin";

    await recordAuditEvent({
      organizationId,
      actorUserId: approverUserId,
      actor: "hr_admin",
      action: "ML_MODEL_VERSION_APPROVED",
      targetType: "ml_model",
      targetId: model.taskType,
      summary: `Model ${model.name} (${model.activeVersionId}) approved for tenant operations`,
      isDemo: true,
    });
    return model;
  }

  const [model] = await db
    .select()
    .from(mlModelRegistryTable)
    .where(
      and(
        eq(mlModelRegistryTable.organizationId, organizationId),
        eq(mlModelRegistryTable.taskType, modelIdOrTask),
      ),
    );

  if (!model) return null;

  await db
    .update(mlModelVersionsTable)
    .set({
      status: "approved",
      approvedByUserId: approverUserId,
      approvedAt: new Date(),
      approvalComment: comment || "Approved by HR Admin",
    })
    .where(
      and(
        eq(mlModelVersionsTable.organizationId, organizationId),
        eq(mlModelVersionsTable.modelRegistryId, model.id),
      ),
    );

  await recordAuditEvent({
    organizationId,
    actorUserId: approverUserId,
    actor: "hr_admin",
    action: "ML_MODEL_VERSION_APPROVED",
    targetType: "ml_model",
    targetId: model.taskType,
    summary: `Model ${model.name} approved for tenant operations`,
  });

  return { ...model, status: "approved", approvedByUserId: approverUserId };
}

/**
 * Record an AI tool audit log entry
 */
export async function recordToolAuditLog(params: {
  organizationId: string;
  userId: string;
  agentRole: string;
  toolName: string;
  inputHash: string;
  status: "success" | "denied" | "error" | "insufficient_data";
  dataProvenance: string;
  latencyMs: number;
  errorMessage?: string;
}) {
  if (!process.env.DATABASE_URL) {
    IN_MEMORY_TOOL_AUDITS.unshift({
      id: crypto.randomUUID(),
      ...params,
      createdAt: new Date().toISOString(),
    });
    return;
  }

  try {
    await db.insert(aiToolAuditLogsTable).values({
      organizationId: params.organizationId,
      userId: params.userId,
      agentRole: params.agentRole,
      toolName: params.toolName,
      inputHash: params.inputHash,
      status: params.status,
      dataProvenance: params.dataProvenance,
      latencyMs: params.latencyMs,
      errorMessage: params.errorMessage ?? null,
    });
  } catch (err) {
    // Non-blocking log persistence failure
    console.warn("Failed to record tool audit log:", err);
  }
}

/**
 * Retrieve recent tool execution audit logs
 */
export async function listToolAuditLogs(organizationId: string, limit: number = 50) {
  if (!process.env.DATABASE_URL) {
    return IN_MEMORY_TOOL_AUDITS.filter((a) => a.organizationId === organizationId).slice(0, limit);
  }

  const rows = await db
    .select()
    .from(aiToolAuditLogsTable)
    .where(eq(aiToolAuditLogsTable.organizationId, organizationId))
    .orderBy(desc(aiToolAuditLogsTable.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    organizationId: r.organizationId,
    userId: r.userId,
    agentRole: r.agentRole,
    toolName: r.toolName,
    inputHash: r.inputHash,
    status: r.status,
    dataProvenance: r.dataProvenance,
    latencyMs: r.latencyMs,
    errorMessage: r.errorMessage,
    createdAt: r.createdAt.toISOString(),
  }));
}
