import { Router, type IRouter, type Request, type Response } from "express";
import { hasPermission, PERMISSIONS } from "../lib/authorization";
import { ensureMembership, requirePermission } from "../middlewares/peopleosAccess";
import {
  computeBrandLabourCostAllocation,
  createOshIncident,
  listBrands,
  listOshIncidents,
  updateOshIncidentStatus,
  upsertBrand,
  type OshIncidentRecord,
} from "../services/brandAndOshService";

const router: IRouter = Router();

// GET /api/workforce-erp/brands
router.get("/workforce-erp/brands", async (req: Request, res: Response) => {
  const membership = await requirePermission(
    req,
    res,
    PERMISSIONS.BRANDS_READ,
  );
  if (!membership) return;

  const brands = listBrands(membership.organizationId);
  const allocation = await computeBrandLabourCostAllocation(membership.organizationId);

  res.json({
    items: brands,
    total: brands.length,
    costAllocation: allocation,
  });
});

// POST /api/workforce-erp/brands
router.post("/workforce-erp/brands", async (req: Request, res: Response) => {
  const membership = await requirePermission(
    req,
    res,
    PERMISSIONS.BRANDS_WRITE,
  );
  if (!membership) return;

  try {
    const brand = await upsertBrand({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actorRole: membership.role,
      id: typeof req.body?.id === "string" ? req.body.id : undefined,
      code: String(req.body?.code ?? ""),
      name: String(req.body?.name ?? ""),
      category: String(req.body?.category ?? "Consumer Goods"),
      allocationSharePct: Number(req.body?.allocationSharePct ?? 25),
      primarySite: String(req.body?.primarySite ?? "Nairobi Production Facility"),
      costCentre: typeof req.body?.costCentre === "string" ? req.body.costCentre : undefined,
      notes: typeof req.body?.notes === "string" ? req.body.notes : undefined,
    });
    const allocation = await computeBrandLabourCostAllocation(membership.organizationId);
    res.status(201).json({ brand, costAllocation: allocation });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to save Rekker brand.",
    });
  }
});

// GET /api/workforce-erp/osh — Restricted OSH Register (read scoped by OSH_READ or self-reported)
router.get("/workforce-erp/osh", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const canReadAll = hasPermission(membership.role, PERMISSIONS.OSH_READ);
  const items = listOshIncidents({
    organizationId: membership.organizationId,
    canReadAll,
    viewerUserId: membership.userId,
    viewerEmployeeId: membership.employeeId ?? null,
  });

  res.json({
    items,
    total: items.length,
    scope: canReadAll ? "organization" : "self_reported_only",
  });
});

// POST /api/workforce-erp/osh — Report an incident or near-miss
router.post("/workforce-erp/osh", async (req: Request, res: Response) => {
  const membership = await ensureMembership(req, res);
  if (!membership) return;

  const validCategories = new Set<OshIncidentRecord["category"]>([
    "near_miss",
    "first_aid",
    "medical_treatment",
    "lost_time",
    "hazard",
  ]);
  const validSeverities = new Set<OshIncidentRecord["severity"]>([
    "low",
    "medium",
    "high",
    "critical",
  ]);
  const category = validCategories.has(req.body?.category)
    ? (req.body.category as OshIncidentRecord["category"])
    : "near_miss";
  const severity = validSeverities.has(req.body?.severity)
    ? (req.body.severity as OshIncidentRecord["severity"])
    : "medium";

  try {
    const created = await createOshIncident({
      organizationId: membership.organizationId,
      actorUserId: membership.userId,
      actorRole: membership.role,
      actorEmployeeId: membership.employeeId ?? null,
      reportedByName: String(req.body?.reportedByName ?? membership.role),
      site: String(req.body?.site ?? "Nairobi Production Facility"),
      departmentName: String(req.body?.departmentName ?? "Formulation & Filling"),
      category,
      severity,
      title: String(req.body?.title ?? ""),
      description: String(req.body?.description ?? ""),
      immediateAction: String(req.body?.immediateAction ?? ""),
      correctiveOwner:
        typeof req.body?.correctiveOwner === "string"
          ? req.body.correctiveOwner
          : null,
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to log OSH incident.",
    });
  }
});

// PATCH /api/workforce-erp/osh/:id — Update incident investigation/closure status
router.patch("/workforce-erp/osh/:id", async (req: Request, res: Response) => {
  const membership = await requirePermission(
    req,
    res,
    PERMISSIONS.OSH_WRITE,
  );
  if (!membership) return;

  const status = req.body?.status;
  if (status !== "reported" && status !== "investigating" && status !== "closed") {
    res.status(400).json({
      error: "status must be 'reported', 'investigating', or 'closed'.",
    });
    return;
  }

  const updated = await updateOshIncidentStatus({
    organizationId: membership.organizationId,
    incidentId: String(req.params.id ?? ""),
    actorUserId: membership.userId,
    actorRole: membership.role,
    status,
    correctiveOwner:
      typeof req.body?.correctiveOwner === "string"
        ? req.body.correctiveOwner
        : undefined,
    immediateAction:
      typeof req.body?.immediateAction === "string"
        ? req.body.immediateAction
        : undefined,
  });

  if (!updated) {
    res.status(404).json({ error: "OSH incident not found." });
    return;
  }

  res.json(updated);
});

export default router;
