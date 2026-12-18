import { desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  ListAuditEventsQueryParams,
  ListAuditEventsResponse,
} from "@workspace/api-zod";
import { auditEventsTable, db } from "@workspace/db";
import {
  listDemoAuditEvents,
  listSensitiveAccessEvents,
  verifyAuditChain,
  verifyAuditHashChain,
} from "../lib/auditService";
import { PERMISSIONS } from "../lib/authorization";
import {
  MODULE_PERMISSION_MATRIX,
  requirePermission,
  requireRoles,
} from "../middlewares/peopleosAccess";
import { serializeSafeCsv } from "../services/rfc4180Csv";

const router: IRouter = Router();
const auditRoles = MODULE_PERMISSION_MATRIX.auditTrail.readRoles;

router.get("/audit-events/verify-chain", async (req, res): Promise<void> => {
  const membership = await requireRoles(req, res, auditRoles);
  if (!membership) return;
  const result = await verifyAuditHashChain(membership.organizationId);
  res.json(result);
});

router.get("/audit-events", async (req, res): Promise<void> => {
  const query = ListAuditEventsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const membership = await requireRoles(req, res, auditRoles);
  if (!membership) return;

  const limit = query.data.limit ?? 30;
  const actionFilter = typeof req.query.action === "string" ? req.query.action.trim().toLowerCase() : "";
  const targetTypeFilter = typeof req.query.targetType === "string" ? req.query.targetType.trim().toLowerCase() : "";
  const actorFilter = typeof req.query.actor === "string" ? req.query.actor.trim().toLowerCase() : "";

  if (!process.env.DATABASE_URL) {
    let items = listDemoAuditEvents(membership.organizationId, 500);
    if (actionFilter) items = items.filter((e) => e.action.toLowerCase().includes(actionFilter));
    if (targetTypeFilter) items = items.filter((e) => e.targetType.toLowerCase() === targetTypeFilter);
    if (actorFilter) items = items.filter((e) => e.actor.toLowerCase().includes(actorFilter));
    res.json(
      ListAuditEventsResponse.parse(
        items.slice(0, limit).map((event) => ({
          id: event.id,
          occurredAt: event.occurredAt,
          actor: event.actor,
          action: event.action,
          targetType: event.targetType,
          targetId: event.targetId,
          summary: event.summary,
          isDemo: event.isDemo,
        })),
      ),
    );
    return;
  }
  let events = await db
    .select()
    .from(auditEventsTable)
    .where(eq(auditEventsTable.organizationId, membership.organizationId))
    .orderBy(desc(auditEventsTable.occurredAt))
    .limit(Math.max(limit, 200));
  if (actionFilter) events = events.filter((e) => e.action.toLowerCase().includes(actionFilter));
  if (targetTypeFilter) events = events.filter((e) => e.targetType.toLowerCase() === targetTypeFilter);
  if (actorFilter) events = events.filter((e) => e.actor.toLowerCase().includes(actorFilter));
  res.json(
    ListAuditEventsResponse.parse(
      events.slice(0, limit).map((event) => ({
        id: event.id,
        occurredAt: event.occurredAt.toISOString(),
        actor: event.actor,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        summary: event.summary,
        isDemo: event.isDemo,
      })),
    ),
  );
});

router.get("/audit-events/export.csv", async (req, res): Promise<void> => {
  const membership = await requireRoles(req, res, auditRoles);
  if (!membership) return;

  const rows = !process.env.DATABASE_URL
    ? listDemoAuditEvents(membership.organizationId, 500)
    : (
        await db
          .select()
          .from(auditEventsTable)
          .where(eq(auditEventsTable.organizationId, membership.organizationId))
          .orderBy(desc(auditEventsTable.occurredAt))
          .limit(500)
      ).map((e) => ({
        id: e.id,
        occurredAt: e.occurredAt.toISOString(),
        actor: e.actor,
        action: e.action,
        targetType: e.targetType,
        targetId: e.targetId,
        summary: e.summary,
      }));

  const csv = serializeSafeCsv(
    ["id", "occurredAt", "actor", "action", "targetType", "targetId", "summary"],
    rows.map((r) => ({
      id: r.id,
      occurredAt: r.occurredAt,
      actor: r.actor,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      summary: r.summary,
    })),
  );

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="rekker-audit-log.csv"');
  res.send(csv);
});

router.get("/admin/audit/verify", async (req, res): Promise<void> => {
  const membership = await requirePermission(req, res, PERMISSIONS.AUDIT_VERIFY);
  if (!membership) return;

  const verification = verifyAuditChain(membership.organizationId);
  const recentChain = listDemoAuditEvents(membership.organizationId, 10).map((e) => ({
    id: e.id,
    seq: e.seq,
    action: e.action,
    occurredAt: e.occurredAt,
    prevHash: e.prevHash,
    hash: e.hash,
  }));

  res.json({
    ...verification,
    recentChain,
  });
});

router.get("/admin/sensitive-access", async (req, res): Promise<void> => {
  const membership = await requirePermission(req, res, PERMISSIONS.AUDIT_READ);
  if (!membership) return;

  const items = listSensitiveAccessEvents(membership.organizationId, 50);
  res.json({ items, total: items.length });
});

export default router;
