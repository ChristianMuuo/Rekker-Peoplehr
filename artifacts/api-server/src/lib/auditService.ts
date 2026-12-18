import crypto from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { auditEventsTable, auditLogTable, db } from "@workspace/db";
import { appendHashChainedAudit, computeAuditEntryHash } from "./auditLogger";
import { demoDateTime, demoMonthLabel, demoYearMonth } from "./demoDateOffset";
import { logger } from "./logger";

export interface AuditEntry {
  id: string;
  organizationId: string;
  seq: number;
  prevHash: string | null;
  hash: string;
  entryPrevHash?: string;
  entryHash?: string;
  occurredAt: string;
  actor: string;
  actorUserId?: string | null;
  onBehalfOf?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  ip?: string | null;
  userAgent?: string | null;
  correlationId?: string;
  isDemo: boolean;
}

export interface SensitiveAccessEntry {
  id: string;
  organizationId: string;
  occurredAt: string;
  actorUserId: string;
  actorRole: string;
  targetEmployeeId: string;
  fieldsAccessed: string[];
  reason: string;
}

export interface AuditChainVerificationResult {
  valid: boolean;
  organizationId: string;
  checkedCount: number;
  firstSeq: number | null;
  lastSeq: number | null;
  tailHash: string | null;
  brokenAtSeq: number | null;
  brokenEventId: string | null;
  reason: string | null;
  verifiedAt: string;
}

export class AuditPersistenceError extends Error {
  readonly status = 503;
  readonly code = "AUDIT_PERSISTENCE_UNAVAILABLE";
  constructor(message: string = "Audit service unavailable; high-risk action blocked for compliance integrity.") {
    super(message);
    this.name = "AuditPersistenceError";
  }
}

export function computeAuditEventHash(
  payload: {
    id: string;
    organizationId: string;
    seq: number;
    prevHash: string | null;
    occurredAt: string;
    actor: string;
    actorUserId?: string | null;
    onBehalfOf?: string | null;
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
  },
): string {
  const canonical = JSON.stringify({
    id: payload.id,
    organizationId: payload.organizationId,
    seq: payload.seq,
    prevHash: payload.prevHash ?? "GENESIS",
    occurredAt: payload.occurredAt,
    actor: payload.actor,
    actorUserId: payload.actorUserId ?? null,
    onBehalfOf: payload.onBehalfOf ?? null,
    action: payload.action,
    targetType: payload.targetType,
    targetId: payload.targetId,
    summary: payload.summary,
  });
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function buildSeededAuditStore(): AuditEntry[] {
  const seedChronological: Array<Omit<AuditEntry, "seq" | "prevHash" | "hash" | "entryPrevHash" | "entryHash">> = [
    {
      id: "audit-003",
      organizationId: "rekker-demo",
      occurredAt: demoDateTime(-7, "16:45:00"),
      actor: "Demo Recruiter 08 (recruiter)",
      actorUserId: "user_demo_recruiter_01",
      onBehalfOf: null,
      action: "CANDIDATE_SCREEN",
      targetType: "candidate",
      targetId: "cand-001",
      summary: "Completed phone interview scorecard for Formulation & Filling Engineer candidate.",
      isDemo: true,
    },
    {
      id: "audit-002",
      organizationId: "rekker-demo",
      occurredAt: demoDateTime(-5, "09:00:00"),
      actor: "Demo Finance 09 (finance_manager)",
      actorUserId: "user_demo_payroll_01",
      onBehalfOf: null,
      action: "PAYROLL_GENERATION",
      targetType: "payroll_period",
      targetId: `period-${demoYearMonth(-1)}`,
      summary: `Finalized statutory KRA & NSSF payroll report for ${demoMonthLabel(-1)}.`,
      isDemo: true,
    },
    {
      id: "audit-001",
      organizationId: "rekker-demo",
      occurredAt: demoDateTime(-1, "14:20:00"),
      actor: "Demo Admin 07 (hr_admin)",
      actorUserId: "user_demo_admin_01",
      onBehalfOf: null,
      action: "LEAVE_APPROVE",
      targetType: "leave_request",
      targetId: "leave-001",
      summary: "Approved annual leave request in sandbox preview.",
      isDemo: true,
    },
  ];

  const chained: AuditEntry[] = [];
  let prevHash: string | null = null;
  let prevEntryHash = "GENESIS";
  seedChronological.forEach((item, index) => {
    const seq = index + 1;
    const hash = computeAuditEventHash({ ...item, seq, prevHash });
    const entryHash = computeAuditEntryHash(prevEntryHash, {
      organizationId: item.organizationId,
      actorUserId: item.actorUserId ?? null,
      action: item.action,
      entityType: item.targetType,
      entityId: item.targetId,
      occurredAtIso: item.occurredAt,
    });
    chained.push({
      ...item,
      seq,
      prevHash,
      hash,
      entryPrevHash: prevEntryHash,
      entryHash,
    });
    prevHash = hash;
    prevEntryHash = entryHash;
  });

  // Maintain newest-first ordering in DEMO_AUDIT_STORE
  return chained.reverse();
}

export const DEMO_AUDIT_STORE: AuditEntry[] = buildSeededAuditStore();
export const SENSITIVE_ACCESS_LOG: SensitiveAccessEntry[] = [
  {
    id: "sens-001",
    organizationId: "rekker-demo",
    occurredAt: demoDateTime(-1, "08:15:00"),
    actorUserId: "user_demo_admin_01",
    actorRole: "hr_admin",
    targetEmployeeId: "10000000-0000-4000-8000-000000000002",
    fieldsAccessed: ["kraPin", "nssfNo", "shaNo"],
    reason: "Statutory payroll reconciliation verification",
  },
];

let forcedAuditFailureForTest = false;
export function __setAuditSinkFailureForTest(fail: boolean): void {
  forcedAuditFailureForTest = fail;
}

export function sanitizeAuditSummary(summary: unknown): string {
  return String(summary ?? "")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/enc:v[12]:[^\s]+/gi, "[ENCRYPTED_FIELD]")
    .replace(/\b[A-Z]\d{9}[A-Z]\b/g, "[REDACTED_PIN]")
    .slice(0, 600);
}

export function listDemoAuditEvents(
  organizationId: string,
  limit: number = 30,
): AuditEntry[] {
  return DEMO_AUDIT_STORE.filter(
    (e) => e.organizationId === organizationId,
  ).slice(0, limit);
}

export async function verifyAuditHashChain(organizationId: string): Promise<{
  valid: boolean;
  totalChecked: number;
  latestHash: string | null;
  brokenEntryId?: string;
}> {
  if (!process.env.DATABASE_URL) {
    const orgEntries = DEMO_AUDIT_STORE
      .filter((e) => e.organizationId === organizationId)
      .slice()
      .reverse();
    let expectedPrev = "GENESIS";
    for (const entry of orgEntries) {
      if (!entry.entryHash || entry.entryPrevHash !== expectedPrev) {
        return {
          valid: false,
          totalChecked: orgEntries.length,
          latestHash: expectedPrev === "GENESIS" ? null : expectedPrev,
          brokenEntryId: entry.id,
        };
      }
      const recomputed = computeAuditEntryHash(expectedPrev, {
        organizationId: entry.organizationId,
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        entityType: entry.targetType,
        entityId: entry.targetId,
        occurredAtIso: entry.occurredAt,
      });
      if (recomputed !== entry.entryHash) {
        return {
          valid: false,
          totalChecked: orgEntries.length,
          latestHash: entry.entryHash,
          brokenEntryId: entry.id,
        };
      }
      expectedPrev = entry.entryHash;
    }
    return {
      valid: true,
      totalChecked: orgEntries.length,
      latestHash: expectedPrev === "GENESIS" ? null : expectedPrev,
    };
  }

  const rows = await db
    .select()
    .from(auditLogTable)
    .where(eq(auditLogTable.organizationId, organizationId))
    .orderBy(asc(auditLogTable.occurredAt), asc(auditLogTable.id));

  let expectedPrev = "GENESIS";
  for (const row of rows) {
    if (row.prevHash !== expectedPrev) {
      return {
        valid: false,
        totalChecked: rows.length,
        latestHash: expectedPrev === "GENESIS" ? null : expectedPrev,
        brokenEntryId: row.id,
      };
    }
    const recomputed = computeAuditEntryHash(expectedPrev, {
      organizationId: row.organizationId,
      actorUserId: row.actorUserId ?? null,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      occurredAtIso: row.occurredAt.toISOString(),
    });
    if (recomputed !== row.hash) {
      return {
        valid: false,
        totalChecked: rows.length,
        latestHash: row.hash,
        brokenEntryId: row.id,
      };
    }
    expectedPrev = row.hash;
  }

  return {
    valid: true,
    totalChecked: rows.length,
    latestHash: expectedPrev === "GENESIS" ? null : expectedPrev,
  };
}

export function verifyAuditChain(
  organizationId: string,
  entriesOverride?: readonly AuditEntry[],
): AuditChainVerificationResult {
  const source = (entriesOverride ?? DEMO_AUDIT_STORE)
    .filter((e) => e.organizationId === organizationId)
    .slice()
    .sort((a, b) => a.seq - b.seq);

  if (source.length === 0) {
    return {
      valid: true,
      organizationId,
      checkedCount: 0,
      firstSeq: null,
      lastSeq: null,
      tailHash: null,
      brokenAtSeq: null,
      brokenEventId: null,
      reason: null,
      verifiedAt: new Date().toISOString(),
    };
  }

  let expectedPrev: string | null = null;
  for (let i = 0; i < source.length; i += 1) {
    const entry = source[i]!;
    if (i > 0 && entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        organizationId,
        checkedCount: i + 1,
        firstSeq: source[0]!.seq,
        lastSeq: source[source.length - 1]!.seq,
        tailHash: source[source.length - 1]!.hash,
        brokenAtSeq: entry.seq,
        brokenEventId: entry.id,
        reason: `Previous hash mismatch at seq ${entry.seq}: expected ${expectedPrev}, got ${entry.prevHash}.`,
        verifiedAt: new Date().toISOString(),
      };
    }
    const recomputed = computeAuditEventHash(entry);
    if (entry.hash !== recomputed) {
      return {
        valid: false,
        organizationId,
        checkedCount: i + 1,
        firstSeq: source[0]!.seq,
        lastSeq: source[source.length - 1]!.seq,
        tailHash: source[source.length - 1]!.hash,
        brokenAtSeq: entry.seq,
        brokenEventId: entry.id,
        reason: `Payload tamper detected at seq ${entry.seq} (${entry.id}): SHA-256 hash mismatch.`,
        verifiedAt: new Date().toISOString(),
      };
    }
    expectedPrev = entry.hash;
  }

  return {
    valid: true,
    organizationId,
    checkedCount: source.length,
    firstSeq: source[0]!.seq,
    lastSeq: source[source.length - 1]!.seq,
    tailHash: source[source.length - 1]!.hash,
    brokenAtSeq: null,
    brokenEventId: null,
    reason: null,
    verifiedAt: new Date().toISOString(),
  };
}

export async function recordSensitiveAccess(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: string;
  targetEmployeeId: string;
  fieldsAccessed: string[];
  reason?: string;
  purpose?: string;
  isDemo?: boolean;
}): Promise<SensitiveAccessEntry> {
  const effectiveReason = params.reason ?? params.purpose ?? "authorized_hr_view";
  const entry: SensitiveAccessEntry = {
    id: `sens-${crypto.randomUUID().slice(0, 12)}`,
    organizationId: params.organizationId,
    occurredAt: new Date().toISOString(),
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    targetEmployeeId: params.targetEmployeeId,
    fieldsAccessed: params.fieldsAccessed,
    reason: sanitizeAuditSummary(effectiveReason),
  };
  SENSITIVE_ACCESS_LOG.unshift(entry);
  if (SENSITIVE_ACCESS_LOG.length > 500) {
    SENSITIVE_ACCESS_LOG.length = 500;
  }
  await recordAuditEvent({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actor: params.actorRole,
    action: "SENSITIVE_PII_ACCESS",
    targetType: "employee",
    targetId: params.targetEmployeeId,
    summary: `Viewed protected fields [${params.fieldsAccessed.join(", ")}] (${entry.reason})`,
    isDemo: params.isDemo ?? !process.env.DATABASE_URL,
  });
  return entry;
}

export function listSensitiveAccessEvents(
  organizationId: string,
  limit: number = 50,
): SensitiveAccessEntry[] {
  return SENSITIVE_ACCESS_LOG.filter(
    (e) => e.organizationId === organizationId,
  ).slice(0, limit);
}

export async function recordAuditEvent(params: {
  organizationId: string;
  actorUserId?: string | null;
  actor: string;
  onBehalfOf?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  ip?: string | null;
  userAgent?: string | null;
  correlationId?: string;
  critical?: boolean;
  isDemo?: boolean;
  tx?: Pick<typeof db, "insert">;
}): Promise<AuditEntry | void> {
  const safeSummary = sanitizeAuditSummary(params.summary);
  const fullSummary = params.correlationId
    ? `${safeSummary} [cid:${params.correlationId}]`
    : safeSummary;

  const orgEntries = DEMO_AUDIT_STORE.filter(
    (e) => e.organizationId === params.organizationId,
  );
  const latest = orgEntries[0] ?? null;
  const nextSeq = latest ? latest.seq + 1 : 1;
  const prevHash = latest ? latest.hash : null;
  const entryPrevHash = latest?.entryHash ?? "GENESIS";
  const id = `audit-${crypto.randomUUID()}`;
  const occurredAt = new Date().toISOString();
  const hash = computeAuditEventHash({
    id,
    organizationId: params.organizationId,
    seq: nextSeq,
    prevHash,
    occurredAt,
    actor: params.actor,
    actorUserId: params.actorUserId ?? null,
    onBehalfOf: params.onBehalfOf ?? null,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    summary: fullSummary,
  });
  const entryHash = computeAuditEntryHash(entryPrevHash, {
    organizationId: params.organizationId,
    actorUserId: params.actorUserId ?? null,
    action: params.action,
    entityType: params.targetType,
    entityId: params.targetId,
    occurredAtIso: occurredAt,
  });

  const entry: AuditEntry = {
    id,
    organizationId: params.organizationId,
    seq: nextSeq,
    prevHash,
    hash,
    entryPrevHash,
    entryHash,
    occurredAt,
    actor: params.actor,
    actorUserId: params.actorUserId ?? null,
    onBehalfOf: params.onBehalfOf ?? null,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    summary: fullSummary,
    beforeJson: params.beforeJson,
    afterJson: params.afterJson,
    ip: params.ip ?? null,
    userAgent: params.userAgent ?? null,
    correlationId: params.correlationId,
    isDemo: params.isDemo ?? !process.env.DATABASE_URL,
  };

  if (forcedAuditFailureForTest) {
    logger.error({ action: params.action, critical: params.critical }, "Audit persistence sink failure");
    if (params.critical) {
      throw new AuditPersistenceError();
    }
    return;
  }

  DEMO_AUDIT_STORE.unshift(entry);
  if (DEMO_AUDIT_STORE.length > 500) {
    DEMO_AUDIT_STORE.length = 500;
  }

  if (process.env.DATABASE_URL) {
    const sink = params.tx ?? db;
    try {
      await sink.insert(auditEventsTable).values({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId ?? null,
        actor: params.actor,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        summary: `${fullSummary} [chain:#${nextSeq}:${hash.slice(0, 12)}]`,
        isDemo: params.isDemo ?? false,
      });
      await appendHashChainedAudit({
        organizationId: params.organizationId,
        actorUserId: params.actorUserId ?? null,
        actorRole: params.actor,
        actorDisplayName: params.actor,
        action: params.action,
        entityType: params.targetType,
        entityId: params.targetId,
        reason: fullSummary,
        correlationId: params.correlationId ?? null,
        isDemo: params.isDemo ?? false,
      });
    } catch (err) {
      logger.error(
        {
          event: "AUDIT_PERSISTENCE_FAILED",
          action: params.action,
          targetType: params.targetType,
          critical: Boolean(params.critical),
          err,
        },
        "Failed to persist audit record to PostgreSQL",
      );
      if (params.critical) {
        throw new AuditPersistenceError();
      }
    }
  }

  return entry;
}
