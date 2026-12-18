import crypto from "node:crypto";
import { recordAuditEvent } from "../lib/auditService";
import { sanitizeText } from "../lib/security";
import { calculateKenyaStatutoryWithConfig, getActiveStatutoryConfig } from "../lib/kenyaPayrollEngine";
import { DEMO_EMPLOYEES_LIST } from "../routes/peopleos";

export interface RekkerBrandRecord {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  category: string;
  allocationSharePct: number;
  primarySite: string;
  costCentre: string;
  isActive: boolean;
  notes: string;
  updatedAt: string;
}

export interface OshIncidentRecord {
  id: string;
  organizationId: string;
  incidentNumber: string;
  site: string;
  departmentName: string;
  category: "near_miss" | "first_aid" | "medical_treatment" | "lost_time" | "hazard";
  severity: "low" | "medium" | "high" | "critical";
  title: string;
  description: string;
  immediateAction: string;
  reportedByUserId: string;
  reportedByEmployeeId: string | null;
  reportedByName: string;
  status: "reported" | "investigating" | "closed";
  correctiveOwner: string | null;
  reportedAt: string;
  closedAt: string | null;
}

const BRAND_STORE = new Map<string, RekkerBrandRecord[]>();
const OSH_STORE = new Map<string, OshIncidentRecord[]>();

function ensureSeededBrands(organizationId: string): RekkerBrandRecord[] {
  if (!BRAND_STORE.has(organizationId)) {
    const now = new Date().toISOString();
    BRAND_STORE.set(organizationId, [
      {
        id: "brand-saffron-milan",
        organizationId,
        code: "SM",
        name: "Saffron Milan",
        category: "Personal Care & Beauty",
        allocationSharePct: 35,
        primarySite: "Nairobi Production Facility",
        costCentre: "CC-BRD-SM",
        isActive: true,
        notes: "Flagship cosmetics & skin care formulation line",
        updatedAt: now,
      },
      {
        id: "brand-bio-saff",
        organizationId,
        code: "BS",
        name: "Bio Saff",
        category: "Botanical Home & Body Care",
        allocationSharePct: 25,
        primarySite: "Nairobi Production Facility",
        costCentre: "CC-BRD-BS",
        isActive: true,
        notes: "Natural soap, lotion and extract formulations",
        updatedAt: now,
      },
      {
        id: "brand-cornells",
        organizationId,
        code: "CRN",
        name: "Cornells",
        category: "Mass Beauty & Fragrances",
        allocationSharePct: 25,
        primarySite: "Nairobi Central Logistics Hub",
        costCentre: "CC-BRD-CRN",
        isActive: true,
        notes: "Regional East Africa distribution & trade channel portfolio",
        updatedAt: now,
      },
      {
        id: "brand-petcare",
        organizationId,
        code: "PET",
        name: "PetCare",
        category: "Veterinary & Pet Hygiene",
        allocationSharePct: 15,
        primarySite: "Nairobi Production Facility",
        costCentre: "CC-BRD-PET",
        isActive: true,
        notes: "Specialty pet grooming & hygiene batch production",
        updatedAt: now,
      },
    ]);
  }
  return BRAND_STORE.get(organizationId)!;
}

function ensureSeededOsh(organizationId: string): OshIncidentRecord[] {
  if (!OSH_STORE.has(organizationId)) {
    OSH_STORE.set(organizationId, [
      {
        id: "osh-2026-001",
        organizationId,
        incidentNumber: "OSH-2026-001",
        site: "Nairobi Production Facility",
        departmentName: "Formulation & Filling",
        category: "near_miss",
        severity: "medium",
        title: "Glycerine tote valve drip on Filling Bay 2",
        description: "Minor floor slip risk identified near automated capping conveyor during shift handover.",
        immediateAction: "Contained spill with absorbent pads, installed drip tray, briefed Line 2 shift team.",
        reportedByUserId: "user_demo_employee_01",
        reportedByEmployeeId: "10000000-0000-4000-8000-000000000002",
        reportedByName: "Mwangi Kariuki",
        status: "investigating",
        correctiveOwner: "Achieng Odhiambo",
        reportedAt: "2026-03-04T06:45:00.000Z",
        closedAt: null,
      },
      {
        id: "osh-2026-002",
        organizationId,
        incidentNumber: "OSH-2026-002",
        site: "Nairobi Central Logistics Hub",
        departmentName: "Logistics & Distribution",
        category: "first_aid",
        severity: "low",
        title: "Minor hand abrasion during pallet wrap loading",
        description: "Warehouse loader sustained minor superficial scrape on carton strapping clip; PPE gloves issued.",
        immediateAction: "First aid kit dressing applied at hub clinic bay; reinforced cut-resistant glove check.",
        reportedByUserId: "user_demo_warehouse_01",
        reportedByEmployeeId: "10000000-0000-4000-8000-000000000003",
        reportedByName: "Juma Omondi",
        status: "closed",
        correctiveOwner: "Juma Omondi",
        reportedAt: "2026-02-19T11:20:00.000Z",
        closedAt: "2026-02-21T15:00:00.000Z",
      },
    ]);
  }
  return OSH_STORE.get(organizationId)!;
}

export function listBrands(organizationId: string): RekkerBrandRecord[] {
  return ensureSeededBrands(organizationId);
}

export async function upsertBrand(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: string;
  id?: string;
  code: string;
  name: string;
  category: string;
  allocationSharePct: number;
  primarySite: string;
  costCentre?: string;
  notes?: string;
}): Promise<RekkerBrandRecord> {
  const list = ensureSeededBrands(params.organizationId);
  const cleanName = sanitizeText(params.name, 80);
  const cleanCode = sanitizeText(params.code, 16).toUpperCase();
  const cleanCategory = sanitizeText(params.category, 80);
  const cleanSite = sanitizeText(params.primarySite, 120);
  const pct = Math.max(0, Math.min(100, Number(params.allocationSharePct) || 0));

  if (!cleanName || !cleanCode) {
    throw new Error("Brand code and name are required.");
  }

  const now = new Date().toISOString();
  const existing = params.id ? list.find((b) => b.id === params.id) : undefined;
  if (existing) {
    existing.code = cleanCode;
    existing.name = cleanName;
    existing.category = cleanCategory || existing.category;
    existing.allocationSharePct = pct;
    existing.primarySite = cleanSite || existing.primarySite;
    existing.costCentre = params.costCentre ? sanitizeText(params.costCentre, 32) : existing.costCentre;
    existing.notes = params.notes !== undefined ? sanitizeText(params.notes, 240) : existing.notes;
    existing.updatedAt = now;

    await recordAuditEvent({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actor: params.actorRole,
      action: "BRAND_UPDATED",
      targetType: "rekker_brand",
      targetId: existing.id,
      summary: `Updated Rekker brand "${existing.name}" (${existing.allocationSharePct}% allocation)`,
      isDemo: !process.env.DATABASE_URL,
    });
    return existing;
  }

  const created: RekkerBrandRecord = {
    id: `brand-${crypto.randomUUID().slice(0, 8)}`,
    organizationId: params.organizationId,
    code: cleanCode,
    name: cleanName,
    category: cleanCategory || "Consumer Goods",
    allocationSharePct: pct,
    primarySite: cleanSite || "Nairobi Production Facility",
    costCentre: params.costCentre ? sanitizeText(params.costCentre, 32) : `CC-BRD-${cleanCode}`,
    isActive: true,
    notes: sanitizeText(params.notes ?? "", 240),
    updatedAt: now,
  };
  list.push(created);

  await recordAuditEvent({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actor: params.actorRole,
    action: "BRAND_CREATED",
    targetType: "rekker_brand",
    targetId: created.id,
    summary: `Added Rekker brand "${created.name}" (${created.code})`,
    isDemo: !process.env.DATABASE_URL,
  });

  return created;
}

const DEMO_COMP_SALARY: Record<string, { base: number; allow: number }> = {
  "10000000-0000-4000-8000-000000000001": { base: 320000, allow: 40000 },
  "10000000-0000-4000-8000-000000000002": { base: 195000, allow: 15000 },
  "10000000-0000-4000-8000-000000000003": { base: 245000, allow: 30000 },
  "10000000-0000-4000-8000-000000000004": { base: 135000, allow: 10000 },
  "10000000-0000-4000-8000-000000000005": { base: 265000, allow: 25000 },
  "10000000-0000-4000-8000-000000000006": { base: 115000, allow: 10000 },
  "10000000-0000-4000-8000-000000000007": { base: 310000, allow: 35000 },
  "10000000-0000-4000-8000-000000000008": { base: 105000, allow: 8000 },
  "10000000-0000-4000-8000-000000000009": { base: 225000, allow: 20000 },
  "10000000-0000-4000-8000-000000000010": { base: 88000, allow: 7000 },
};

/**
 * Reconciles total employer labour cost (Gross + Employer NSSF + Employer AHL + Employer NITA)
 * across active Rekker brands so Sum(allocatedCostKes) === totalLabourCostKes with zero drift.
 */
export async function computeBrandLabourCostAllocation(organizationId: string) {
  const brands = listBrands(organizationId).filter((b) => b.isActive);
  const cfg = await getActiveStatutoryConfig(organizationId);

  let totalGrossKes = 0;
  let totalEmployerNssfKes = 0;
  let totalEmployerAhlKes = 0;
  let totalEmployerNitaKes = 0;

  for (const emp of DEMO_EMPLOYEES_LIST) {
    if (emp.status === "former") continue;
    const comp = DEMO_COMP_SALARY[emp.id] ?? { base: 110000, allow: 10000 };
    const calc = calculateKenyaStatutoryWithConfig(comp.base, comp.allow, 0, cfg);
    totalGrossKes += calc.grossPay;
    totalEmployerNssfKes += calc.employerNssf;
    totalEmployerAhlKes += calc.employerHousingLevy;
    totalEmployerNitaKes += calc.employerNita;
  }

  const totalLabourCostKes =
    totalGrossKes + totalEmployerNssfKes + totalEmployerAhlKes + totalEmployerNitaKes;

  const weightSum = brands.reduce((acc, b) => acc + Math.max(0, b.allocationSharePct), 0) || 1;
  let runningAllocated = 0;

  const allocations = brands.map((brand, idx) => {
    const normalizedShare = Math.max(0, brand.allocationSharePct) / weightSum;
    let allocatedCostKes: number;
    if (idx === brands.length - 1) {
      allocatedCostKes = totalLabourCostKes - runningAllocated;
    } else {
      allocatedCostKes = Math.round(totalLabourCostKes * normalizedShare);
      runningAllocated += allocatedCostKes;
    }
    return {
      brandId: brand.id,
      code: brand.code,
      brandName: brand.name,
      category: brand.category,
      costCentre: brand.costCentre,
      primarySite: brand.primarySite,
      configuredSharePct: brand.allocationSharePct,
      normalizedSharePct: Math.round(normalizedShare * 1000) / 10,
      allocatedCostKes,
    };
  });

  const sumAllocatedKes = allocations.reduce((s, a) => s + a.allocatedCostKes, 0);

  return {
    statutoryScheduleName: cfg.name,
    headcount: DEMO_EMPLOYEES_LIST.filter((e) => e.status !== "former").length,
    totalGrossKes,
    totalEmployerNssfKes,
    totalEmployerAhlKes,
    totalEmployerNitaKes,
    totalLabourCostKes,
    sumAllocatedKes,
    exactReconciled: sumAllocatedKes === totalLabourCostKes,
    allocations,
  };
}

export function listOshIncidents(params: {
  organizationId: string;
  canReadAll: boolean;
  viewerUserId: string;
  viewerEmployeeId: string | null;
}): OshIncidentRecord[] {
  const all = ensureSeededOsh(params.organizationId);
  if (params.canReadAll) return all;
  return all.filter((inc) => inc.reportedByUserId === params.viewerUserId);
}

export async function createOshIncident(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: string;
  actorEmployeeId: string | null;
  reportedByName: string;
  site: string;
  departmentName: string;
  category: OshIncidentRecord["category"];
  severity: OshIncidentRecord["severity"];
  title: string;
  description: string;
  immediateAction: string;
  correctiveOwner?: string | null;
}): Promise<OshIncidentRecord> {
  const list = ensureSeededOsh(params.organizationId);
  const title = sanitizeText(params.title, 140);
  const description = sanitizeText(params.description, 800);
  const immediateAction = sanitizeText(params.immediateAction, 500);
  if (!title || !description) {
    throw new Error("OSH incident title and description are required.");
  }

  const created: OshIncidentRecord = {
    id: `osh-${crypto.randomUUID().slice(0, 8)}`,
    organizationId: params.organizationId,
    incidentNumber: `OSH-2026-${String(list.length + 1).padStart(3, "0")}`,
    site: sanitizeText(params.site || "Nairobi Production Facility", 120),
    departmentName: sanitizeText(params.departmentName || "Formulation & Filling", 120),
    category: params.category,
    severity: params.severity,
    title,
    description,
    immediateAction: immediateAction || "Immediate supervisor containment logged.",
    reportedByUserId: params.actorUserId,
    reportedByEmployeeId: params.actorEmployeeId,
    reportedByName: sanitizeText(params.reportedByName, 120),
    status: "reported",
    correctiveOwner: params.correctiveOwner ? sanitizeText(params.correctiveOwner, 120) : null,
    reportedAt: new Date().toISOString(),
    closedAt: null,
  };
  list.unshift(created);

  await recordAuditEvent({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actor: params.actorRole,
    action: "OSH_INCIDENT_REPORTED",
    targetType: "osh_incident",
    targetId: created.id,
    summary: `Reported OSH ${created.severity} ${created.category}: ${created.title} (${created.site})`,
    critical: true,
    isDemo: !process.env.DATABASE_URL,
  });

  return created;
}

export async function updateOshIncidentStatus(params: {
  organizationId: string;
  incidentId: string;
  actorUserId: string;
  actorRole: string;
  status: "reported" | "investigating" | "closed";
  correctiveOwner?: string | null;
  immediateAction?: string;
}): Promise<OshIncidentRecord | null> {
  const list = ensureSeededOsh(params.organizationId);
  const target = list.find((i) => i.id === params.incidentId);
  if (!target) return null;

  target.status = params.status;
  if (params.correctiveOwner !== undefined) {
    target.correctiveOwner = params.correctiveOwner ? sanitizeText(params.correctiveOwner, 120) : null;
  }
  if (params.immediateAction) {
    target.immediateAction = sanitizeText(params.immediateAction, 500);
  }
  if (params.status === "closed" && !target.closedAt) {
    target.closedAt = new Date().toISOString();
  }

  await recordAuditEvent({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actor: params.actorRole,
    action: "OSH_INCIDENT_UPDATED",
    targetType: "osh_incident",
    targetId: target.id,
    summary: `Updated OSH incident ${target.incidentNumber} to status "${target.status}"`,
    critical: true,
    isDemo: !process.env.DATABASE_URL,
  });

  return target;
}
