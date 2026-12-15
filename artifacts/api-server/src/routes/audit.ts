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
} from "../lib/auditService";
import { PERMISSIONS } from "../lib/authorization";
import { serializeSafeCsv } from "../services/rfc4180Csv";
import {
  MODULE_PERMISSION_MATRIX,
  requirePermission,
  requireRoles,
} from "../middlewares/peopleosAccess";

const router: IRouter = Router();
const auditRoles = MODULE_PERMISSION_MATRIX.auditTrail.readRoles;

router.get("/audit-events", async (req, res): Promise<void> => {
  const query = ListAuditEventsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const membership = await requireRoles(req, res, auditRoles);
  if (!membership) return;

  const limit = query.data.limit ?? 30;
  if (!process.env.DATABASE_URL) {
    res.json(
      ListAuditEventsResponse.parse(
        listDemoAuditEvents(membership.organizationId, limit).map((event) => ({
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
  const events = await db
    .select()
    .from(auditEventsTable)
    .where(eq(auditEventsTable.organizationId, membership.organizationId))
    .orderBy(desc(auditEventsTable.occurredAt))
    .limit(limit);
  res.json(
    ListAuditEventsResponse.parse(
      events.map((event) => ({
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
      ).map((event) => ({
        id: event.id,
        occurredAt: event.occurredAt.toISOString(),
        actor: event.actor,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        summary: event.summary,
      }));

  const headers = ["id", "occurredAt", "actor", "action", "targetType", "targetId", "summary"];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="rekker-audit-log.csv"');
  res.send(serializeSafeCsv(headers, rows));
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
