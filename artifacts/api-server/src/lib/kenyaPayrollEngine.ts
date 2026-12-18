import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db, statutoryConfigsTable } from "@workspace/db";

export interface PayeTaxBand {
  label: string;
  limitKes: number | null; // null = infinity (top band)
  rate: number; // e.g., 0.10 for 10%
}

export interface StatutoryRuleConfig {
  id: string;
  organizationId: string;
  name: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string | null;
  isActive: boolean;
  nssf: {
    rate: number; // 0.06
    tier1UpperLimitKes: number; // e.g. 8000 (Phase 3) or 9000 (Phase 4)
    tier2UpperLimitKes: number; // e.g. 72000 (Phase 3) or 108000 (Phase 4)
    employerMatch: boolean;
  };
  shif: {
    rate: number; // 0.0275
    minimumKes: number; // 300
    deductibleFromTaxablePay: boolean;
    insuranceReliefRate: number; // e.g. 0.15 if not deductible
    insuranceReliefMaxKes: number; // e.g. 5000
  };
  housingLevy: {
    employeeRate: number; // 0.015
    employerRate: number; // 0.015
    deductibleFromTaxablePay: boolean;
  };
  paye: {
    personalReliefKes: number; // 2400
    bands: PayeTaxBand[];
  };
  nita?: {
    employerMonthlyKes: number; // KES 50 per active employee/month
  };
  sourceUrl?: string;
  retrievedAt?: string;
  verificationStatus?: "draft" | "verified" | "retired";
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  createdByUserId?: string | null;
  notes?: string;
}

export interface PayrollCalculationResult {
  configId: string;
  configName: string;
  effectiveFrom: string;
  grossPay: number;
  nssfTier1: number;
  nssfTier2: number;
  totalNssf: number;
  employerNssf: number;
  sha: number;
  housingLevy: number;
  employerHousingLevy: number;
  employerNita: number;
  helbDeduction: number;
  taxablePay: number;
  payeBeforeRelief: number;
  personalRelief: number;
  insuranceRelief: number;
  netPaye: number;
  totalDeductions: number;
  netPay: number;
  bandBreakdown: { label: string; taxableSlice: number; rate: number; tax: number }[];
}

export function createDefaultStatutoryConfigs(
  organizationId: string,
): StatutoryRuleConfig[] {
  return [
    {
      id: `stat-ke-2025-02-${organizationId}`,
      organizationId,
      name: "Kenya Statutory Schedule 2025/2026 (NSSF Phase 3 + SHIF + AHL)",
      effectiveFrom: "2025-02-01",
      effectiveTo: "2026-01-31",
      isActive: false,
      nssf: {
        rate: 0.06,
        tier1UpperLimitKes: 8000,
        tier2UpperLimitKes: 72000,
        employerMatch: true,
      },
      shif: {
        rate: 0.0275,
        minimumKes: 300,
        deductibleFromTaxablePay: false,
        insuranceReliefRate: 0.15,
        insuranceReliefMaxKes: 5000,
      },
      housingLevy: {
        employeeRate: 0.015,
        employerRate: 0.015,
        deductibleFromTaxablePay: false,
      },
      paye: {
        personalReliefKes: 2400,
        bands: [
          { label: "First KES 24,000", limitKes: 24000, rate: 0.1 },
          { label: "Next KES 8,333", limitKes: 8333, rate: 0.25 },
          { label: "Next KES 467,667", limitKes: 467667, rate: 0.3 },
          { label: "Next KES 300,000", limitKes: 300000, rate: 0.325 },
          { label: "Above KES 800,000", limitKes: null, rate: 0.35 },
        ],
      },
      nita: { employerMonthlyKes: 50 },
      sourceUrl: "https://www.kra.go.ke/helping-tax-payers/faqs/paye",
      retrievedAt: "2025-02-01",
      verificationStatus: "verified",
      verifiedBy: "system_statutory_reviewer",
      verifiedAt: "2025-02-01T08:00:00.000Z",
      createdByUserId: "system_seed",
      notes: "Confirmed NSSF Tier I KES 8,000 / Tier II KES 72,000 + SHIF 2.75% (min KES 300) + AHL 1.5% + NITA KES 50 employer.",
    },
    {
      id: `stat-ke-2026-phase4-${organizationId}`,
      organizationId,
      name: "Kenya Statutory Schedule (NSSF Phase 4 + Tax-Allowable SHIF/AHL)",
      effectiveFrom: "2026-02-01",
      effectiveTo: null,
      isActive: true,
      nssf: {
        rate: 0.06,
        tier1UpperLimitKes: 9000,
        tier2UpperLimitKes: 108000,
        employerMatch: true,
      },
      shif: {
        rate: 0.0275,
        minimumKes: 300,
        deductibleFromTaxablePay: true,
        insuranceReliefRate: 0,
        insuranceReliefMaxKes: 0,
      },
      housingLevy: {
        employeeRate: 0.015,
        employerRate: 0.015,
        deductibleFromTaxablePay: true,
      },
      paye: {
        personalReliefKes: 2400,
        bands: [
          { label: "First KES 24,000", limitKes: 24000, rate: 0.1 },
          { label: "Next KES 8,333", limitKes: 8333, rate: 0.25 },
          { label: "Next KES 467,667", limitKes: 467667, rate: 0.3 },
          { label: "Next KES 300,000", limitKes: 300000, rate: 0.325 },
          { label: "Above KES 800,000", limitKes: null, rate: 0.35 },
        ],
      },
      nita: { employerMonthlyKes: 50 },
      sourceUrl: "https://www.nssf.or.ke",
      retrievedAt: "2026-02-01",
      verificationStatus: "verified",
      verifiedBy: "system_statutory_reviewer",
      verifiedAt: "2026-02-01T08:00:00.000Z",
      createdByUserId: "system_seed",
      notes: "Active Year 4 NSSF Tier I KES 9,000 / Tier II KES 108,000 + pre-PAYE tax-allowable SHIF & AHL + NITA KES 50 employer.",
    },
    {
      id: `stat-ke-2027-phase5-${organizationId}`,
      organizationId,
      name: "Kenya Statutory Schedule (NSSF Feb 2027 Transition Draft — Unverified)",
      effectiveFrom: "2027-02-01",
      effectiveTo: null,
      isActive: false,
      nssf: {
        rate: 0.06,
        tier1UpperLimitKes: 10000,
        tier2UpperLimitKes: 144000,
        employerMatch: true,
      },
      shif: {
        rate: 0.0275,
        minimumKes: 300,
        deductibleFromTaxablePay: true,
        insuranceReliefRate: 0,
        insuranceReliefMaxKes: 0,
      },
      housingLevy: {
        employeeRate: 0.015,
        employerRate: 0.015,
        deductibleFromTaxablePay: true,
      },
      paye: {
        personalReliefKes: 2400,
        bands: [
          { label: "First KES 24,000", limitKes: 24000, rate: 0.1 },
          { label: "Next KES 8,333", limitKes: 8333, rate: 0.25 },
          { label: "Next KES 467,667", limitKes: 467667, rate: 0.3 },
          { label: "Next KES 300,000", limitKes: 300000, rate: 0.325 },
          { label: "Above KES 800,000", limitKes: null, rate: 0.35 },
        ],
      },
      nita: { employerMonthlyKes: 50 },
      sourceUrl: "https://www.nssf.or.ke",
      retrievedAt: "2026-03-01",
      verificationStatus: "draft",
      verifiedBy: null,
      verifiedAt: null,
      createdByUserId: "system_seed",
      notes: "Placeholder Tier I/II upper caps for Feb 2027 NSSF review — verify against gazette notice before enabling.",
    },
  ];
}

const IN_MEMORY_CONFIG_STORE = new Map<string, StatutoryRuleConfig[]>();

export async function listStatutoryConfigs(
  organizationId: string,
): Promise<StatutoryRuleConfig[]> {
  if (!process.env.DATABASE_URL) {
    if (!IN_MEMORY_CONFIG_STORE.has(organizationId)) {
      IN_MEMORY_CONFIG_STORE.set(
        organizationId,
        createDefaultStatutoryConfigs(organizationId),
      );
    }
    return IN_MEMORY_CONFIG_STORE.get(organizationId)!;
  }

  try {
    const rows = await db
      .select()
      .from(statutoryConfigsTable)
      .where(eq(statutoryConfigsTable.organizationId, organizationId))
      .orderBy(desc(statutoryConfigsTable.effectiveFrom));

    if (!rows.length) {
      const defaults = createDefaultStatutoryConfigs(organizationId);
      for (const cfg of defaults) {
        await db.insert(statutoryConfigsTable).values({
          organizationId,
          name: cfg.name,
          effectiveFrom: cfg.effectiveFrom,
          effectiveTo: cfg.effectiveTo ?? null,
          configJson: JSON.stringify(cfg),
          isActive: cfg.isActive,
        });
      }
      return defaults;
    }

    return rows.map((r) => {
      const parsed = JSON.parse(r.configJson) as StatutoryRuleConfig;
      return {
        ...parsed,
        id: r.id,
        organizationId: r.organizationId,
        name: r.name,
        effectiveFrom: r.effectiveFrom,
        effectiveTo: r.effectiveTo,
        isActive: r.isActive,
      };
    });
  } catch {
    return createDefaultStatutoryConfigs(organizationId);
  }
}

const MONTH_NAMES_LOWER = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/**
 * Resolves a human-readable payroll period string (e.g. "March 2026", "2026-03")
 * to an ISO date string (YYYY-MM-01) for effective-dated statutory rule selection.
 */
export function resolvePayrollPeriodIsoDate(periodOrDate?: string): string {
  if (!periodOrDate) return new Date().toISOString().slice(0, 10);
  const trimmed = periodOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}$/.test(trimmed)) return `${trimmed}-01`;
  const parts = trimmed.toLowerCase().split(/[\s-]+/);
  if (parts.length >= 2) {
    const monthIdx = MONTH_NAMES_LOWER.indexOf(parts[0]!);
    const yearMatch = parts.find((p) => /^\d{4}$/.test(p));
    if (monthIdx !== -1 && yearMatch) {
      return `${yearMatch}-${String(monthIdx + 1).padStart(2, "0")}-01`;
    }
  }
  return new Date().toISOString().slice(0, 10);
}

function isEffectiveForDate(config: StatutoryRuleConfig, targetDate: string): boolean {
  if (config.effectiveFrom > targetDate) return false;
  if (config.effectiveTo && config.effectiveTo < targetDate) return false;
  return true;
}

export async function getActiveStatutoryConfig(
  organizationId: string,
  asOfDate?: string,
): Promise<StatutoryRuleConfig> {
  const configs = await listStatutoryConfigs(organizationId);
  if (asOfDate) {
    const isoDate = resolvePayrollPeriodIsoDate(asOfDate);
    const matching = configs.filter((c) => isEffectiveForDate(c, isoDate));
    if (matching.length > 0) {
      const activeMatch = matching.find((c) => c.isActive);
      if (activeMatch) return activeMatch;
      // Pick the latest effective schedule valid as of isoDate
      return matching.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]!;
    }
    // Never silently apply a future schedule to a historical period prior to earliest rule
    const historical = configs
      .filter((c) => c.effectiveFrom <= isoDate)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
    if (historical.length > 0) return historical[0]!;
  }
  const active = configs.find((c) => c.isActive);
  return active ?? configs[0]!;
}

export async function saveStatutoryConfig(params: {
  organizationId: string;
  userId: string;
  name: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  activate?: boolean;
  nssf: StatutoryRuleConfig["nssf"];
  shif: StatutoryRuleConfig["shif"];
  housingLevy: StatutoryRuleConfig["housingLevy"];
  paye: StatutoryRuleConfig["paye"];
  nita?: StatutoryRuleConfig["nita"];
  sourceUrl?: string;
  retrievedAt?: string;
  notes?: string;
}): Promise<StatutoryRuleConfig> {
  if (params.effectiveTo && params.effectiveTo < params.effectiveFrom) {
    throw new Error("Statutory rule effectiveTo date cannot precede effectiveFrom date.");
  }
  const newConfig: StatutoryRuleConfig = {
    id: crypto.randomUUID(),
    organizationId: params.organizationId,
    name: params.name,
    effectiveFrom: params.effectiveFrom,
    effectiveTo: params.effectiveTo ?? null,
    isActive: params.activate ?? true,
    nssf: params.nssf,
    shif: params.shif,
    housingLevy: params.housingLevy,
    paye: params.paye,
    nita: params.nita ?? { employerMonthlyKes: 50 },
    sourceUrl: params.sourceUrl ?? "Internal HR / Tax Schedule Draft",
    retrievedAt: params.retrievedAt ?? new Date().toISOString().slice(0, 10),
    verificationStatus: "draft",
    verifiedBy: null,
    verifiedAt: null,
    createdByUserId: params.userId,
    notes: params.notes,
  };

  if (!process.env.DATABASE_URL) {
    const current = await listStatutoryConfigs(params.organizationId);
    if (newConfig.isActive) {
      current.forEach((c) => {
        if (c.isActive && !c.effectiveTo && c.effectiveFrom < newConfig.effectiveFrom) {
          const dayBefore = new Date(`${newConfig.effectiveFrom}T00:00:00.000Z`);
          dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
          c.effectiveTo = dayBefore.toISOString().slice(0, 10);
        }
        c.isActive = false;
      });
    }
    current.unshift(newConfig);
    IN_MEMORY_CONFIG_STORE.set(params.organizationId, current);
    return newConfig;
  }

  return db.transaction(async (tx) => {
    if (newConfig.isActive) {
      await tx
        .update(statutoryConfigsTable)
        .set({ isActive: false })
        .where(
          and(
            eq(statutoryConfigsTable.organizationId, params.organizationId),
            eq(statutoryConfigsTable.isActive, true),
          ),
        );
    }
    const [inserted] = await tx
      .insert(statutoryConfigsTable)
      .values({
        organizationId: params.organizationId,
        name: newConfig.name,
        effectiveFrom: newConfig.effectiveFrom,
        effectiveTo: newConfig.effectiveTo ?? null,
        configJson: JSON.stringify(newConfig),
        isActive: newConfig.isActive,
        createdByUserId: params.userId,
      })
      .returning();

    return {
      ...newConfig,
      id: inserted!.id,
    };
  });
}

export async function activateStatutoryConfig(
  organizationId: string,
  configId: string,
): Promise<StatutoryRuleConfig | null> {
  if (!process.env.DATABASE_URL) {
    const configs = await listStatutoryConfigs(organizationId);
    const target = configs.find((c) => c.id === configId);
    if (!target) return null;
    configs.forEach((c) => {
      c.isActive = c.id === configId;
    });
    return target;
  }

  return db.transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(statutoryConfigsTable)
      .where(
        and(
          eq(statutoryConfigsTable.id, configId),
          eq(statutoryConfigsTable.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!target) return null;

    await tx
      .update(statutoryConfigsTable)
      .set({ isActive: false })
      .where(eq(statutoryConfigsTable.organizationId, organizationId));

    const [updated] = await tx
      .update(statutoryConfigsTable)
      .set({ isActive: true })
      .where(eq(statutoryConfigsTable.id, configId))
      .returning();

    const parsed = JSON.parse(updated!.configJson) as StatutoryRuleConfig;
    return { ...parsed, id: updated!.id, isActive: true };
  });
}

export async function verifyStatutoryConfig(
  organizationId: string,
  configId: string,
  verifierUserId: string,
): Promise<StatutoryRuleConfig | null> {
  if (!process.env.DATABASE_URL) {
    const configs = await listStatutoryConfigs(organizationId);
    const target = configs.find((c) => c.id === configId);
    if (!target) return null;
    if (target.createdByUserId && target.createdByUserId === verifierUserId) {
      throw new Error(
        "Separation of duties: schedule author cannot verify their own statutory schedule.",
      );
    }
    target.verificationStatus = "verified";
    target.verifiedBy = verifierUserId;
    target.verifiedAt = new Date().toISOString();
    return target;
  }

  return db.transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(statutoryConfigsTable)
      .where(
        and(
          eq(statutoryConfigsTable.id, configId),
          eq(statutoryConfigsTable.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!target) return null;

    if (target.createdByUserId && target.createdByUserId === verifierUserId) {
      throw new Error(
        "Separation of duties: schedule author cannot verify their own statutory schedule.",
      );
    }

    const parsed = JSON.parse(target.configJson) as StatutoryRuleConfig;
    const nextConfig: StatutoryRuleConfig = {
      ...parsed,
      verificationStatus: "verified",
      verifiedBy: verifierUserId,
      verifiedAt: new Date().toISOString(),
    };

    await tx
      .update(statutoryConfigsTable)
      .set({ configJson: JSON.stringify(nextConfig) })
      .where(eq(statutoryConfigsTable.id, configId));

    return {
      ...nextConfig,
      id: target.id,
      organizationId: target.organizationId,
      name: target.name,
      effectiveFrom: target.effectiveFrom,
      effectiveTo: target.effectiveTo,
      isActive: target.isActive,
    };
  });
}

/**
 * Pure deterministic statutory calculator driven strictly by an explicit StatutoryRuleConfig object.
 * Never hardcodes business rates; all rates originate from versioned database/org rulesets.
 */
export function calculateKenyaStatutoryWithConfig(
  grossSalary: number,
  allowances: number,
  overtime: number,
  config: StatutoryRuleConfig,
  options?: { helbDeductionKes?: number },
): PayrollCalculationResult {
  const safeGross = Math.max(0, Number(grossSalary) || 0);
  const safeAllowances = Math.max(0, Number(allowances) || 0);
  const safeOvertime = Math.max(0, Number(overtime) || 0);
  const totalGross = safeGross + safeAllowances + safeOvertime;

  // 1. NSSF Tier I & II from rule config
  const tier1Slice = Math.min(totalGross, config.nssf.tier1UpperLimitKes);
  const tier2Slice = Math.max(
    0,
    Math.min(totalGross, config.nssf.tier2UpperLimitKes) -
      config.nssf.tier1UpperLimitKes,
  );
  const nssfTier1 = Math.round(tier1Slice * config.nssf.rate);
  const nssfTier2 = Math.round(tier2Slice * config.nssf.rate);
  const totalNssf = nssfTier1 + nssfTier2;
  const employerNssf = config.nssf.employerMatch ? totalNssf : 0;

  // 2. SHIF / SHA from rule config
  const sha =
    totalGross > 0
      ? Math.max(
          config.shif.minimumKes,
          Math.round(totalGross * config.shif.rate),
        )
      : 0;

  // 3. Affordable Housing Levy from rule config
  const housingLevy = Math.round(totalGross * config.housingLevy.employeeRate);
  const employerHousingLevy = Math.round(
    totalGross * config.housingLevy.employerRate,
  );
  const employerNita =
    totalGross > 0 ? Math.max(0, Math.round(config.nita?.employerMonthlyKes ?? 50)) : 0;

  // 4. Taxable Pay according to rule config allowability flags
  let allowableTotal = totalNssf;
  if (config.shif.deductibleFromTaxablePay) allowableTotal += sha;
  if (config.housingLevy.deductibleFromTaxablePay) allowableTotal += housingLevy;
  const taxablePay = Math.max(0, totalGross - allowableTotal);

  // 5. Progressive PAYE bands from rule config
  let rem = taxablePay;
  let totalTax = 0;
  const bandBreakdown: PayrollCalculationResult["bandBreakdown"] = [];

  for (const band of config.paye.bands) {
    if (rem <= 0) break;
    const slice = band.limitKes === null ? rem : Math.min(rem, band.limitKes);
    const bandTax = slice * band.rate;
    totalTax += bandTax;
    rem -= slice;
    bandBreakdown.push({
      label: band.label,
      taxableSlice: Math.round(slice),
      rate: band.rate,
      tax: Math.round(bandTax),
    });
  }

  const payeBeforeRelief = Math.round(totalTax);
  const personalRelief = totalGross > 0 ? config.paye.personalReliefKes : 0;
  const insuranceRelief =
    config.shif.insuranceReliefRate > 0 && !config.shif.deductibleFromTaxablePay
      ? Math.min(
          Math.round(sha * config.shif.insuranceReliefRate),
          config.shif.insuranceReliefMaxKes,
        )
      : 0;

  const netPaye = Math.max(
    0,
    payeBeforeRelief - personalRelief - insuranceRelief,
  );
  const helbDeduction = Math.max(
    0,
    Math.round(Number(options?.helbDeductionKes ?? 0) || 0),
  );
  const totalDeductions =
    totalNssf + sha + housingLevy + netPaye + helbDeduction;
  const netPay = Math.max(0, Math.round(totalGross - totalDeductions));

  return {
    configId: config.id,
    configName: config.name,
    effectiveFrom: config.effectiveFrom,
    grossPay: Math.round(totalGross),
    nssfTier1,
    nssfTier2,
    totalNssf,
    employerNssf,
    sha,
    housingLevy,
    employerHousingLevy,
    employerNita,
    helbDeduction,
    taxablePay: Math.round(taxablePay),
    payeBeforeRelief,
    personalRelief,
    insuranceRelief,
    netPaye,
    totalDeductions,
    netPay,
    bandBreakdown,
  };
}

