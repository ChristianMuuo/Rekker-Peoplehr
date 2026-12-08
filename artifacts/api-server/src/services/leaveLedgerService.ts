import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  leaveBalancesTable,
  leaveTransactionsTable,
} from "@workspace/db";

export type LeaveLedgerEntryType =
  | "opening_balance"
  | "annual_entitlement"
  | "monthly_accrual"
  | "pending_reservation"
  | "reservation_release"
  | "approved_deduction"
  | "cancellation_reversal"
  | "carry_forward_credit"
  | "adjustment"
  | "historical_migration";

export interface LeaveLedgerItem {
  id: string;
  organizationId: string;
  employeeId: string;
  leaveTypeCode: string;
  leaveYear: number;
  entryType: LeaveLedgerEntryType;
  daysHundredths: number;
  leaveRequestId: string | null;
  reason: string;
  idempotencyKey: string | null;
  createdByUserId: string | null;
  createdAt: string;
}

export interface LeaveBalanceSnapshot {
  organizationId: string;
  employeeId: string;
  leaveTypeCode: string;
  leaveYear: number;
  entitledHundredths: number;
  accruedHundredths: number;
  usedHundredths: number;
  pendingHundredths: number;
  availableHundredths: number;
  carriedForwardHundredths: number;
  expiredHundredths: number;
}

const DEMO_LEAVE_LEDGER: LeaveLedgerItem[] = [];
const DEMO_LEAVE_BALANCES = new Map<string, LeaveBalanceSnapshot>();

function balanceMapKey(
  orgId: string,
  empId: string,
  leaveTypeCode: string,
  year: number,
): string {
  return `${orgId}:${empId}:${leaveTypeCode}:${year}`;
}

export function daysToHundredths(days: number): number {
  return Math.round(days * 100);
}

export function hundredthsToWholeDays(hundredths: number): number {
  return Math.round(hundredths / 100);
}

export function validateKenyaStatutoryLeaveFloor(input: {
  name: string;
  code?: string;
  entitlementDays: number;
}): { valid: boolean; code: string | null; message: string | null; sourceUrl: string } {
  const sourceUrl =
    "https://new.kenyalaw.org/akn/ke/act/2007/11/eng%402024-04-26";
  const normalized = input.name.trim().toLowerCase();
  const code = (input.code ?? "").trim().toLowerCase();

  if ((normalized.includes("annual") || code === "annual") && input.entitlementDays < 21) {
    return {
      valid: false,
      code: "ANNUAL_LEAVE_BELOW_STATUTORY_FLOOR",
      message:
        "Employment Act 2007 s.28 mandates at least 21 working days of paid annual leave per 12 consecutive months.",
      sourceUrl,
    };
  }
  if ((normalized.includes("paternity") || code === "paternity") && input.entitlementDays < 14) {
    return {
      valid: false,
      code: "PATERNITY_BELOW_STATUTORY_FLOOR",
      message:
        "Employment Act 2007 s.29(8) mandates 2 weeks (14 calendar days) paid paternity leave.",
      sourceUrl,
    };
  }
  if ((normalized.includes("maternity") || code === "maternity") && input.entitlementDays < 90) {
    return {
      valid: false,
      code: "MATERNITY_BELOW_STATUTORY_FLOOR",
      message:
        "Employment Act 2007 s.29(1) mandates at least 3 months (90 calendar days) paid maternity leave.",
      sourceUrl,
    };
  }
  return { valid: true, code: null, message: null, sourceUrl };
}

export function computeAccruedHundredths(
  entitlementDays: number,
  accrualMethod: string,
  year: number,
  asOf: Date = new Date(),
): number {
  const fullHundredths = daysToHundredths(entitlementDays);
  if (year < asOf.getUTCFullYear()) return fullHundredths;
  if (year > asOf.getUTCFullYear()) return 0;
  if (accrualMethod === "monthly") {
    const wholeAccrued = Math.floor((entitlementDays * (asOf.getUTCMonth() + 1)) / 12);
    return daysToHundredths(wholeAccrued);
  }
  return fullHundredths;
}

export async function ensureLeaveBalanceInitialized(params: {
  organizationId: string;
  employeeId: string;
  leaveTypeCode: string;
  leaveYear: number;
  entitlementDays: number;
  accrualMethod: string;
  initialUsedDays?: number;
  initialPendingDays?: number;
  tx?: typeof db;
}): Promise<LeaveBalanceSnapshot> {
  const entitledH = daysToHundredths(params.entitlementDays);
  const accruedH = computeAccruedHundredths(
    params.entitlementDays,
    params.accrualMethod,
    params.leaveYear,
  );
  const key = balanceMapKey(
    params.organizationId,
    params.employeeId,
    params.leaveTypeCode,
    params.leaveYear,
  );

  if (!process.env.DATABASE_URL) {
    const existing = DEMO_LEAVE_BALANCES.get(key);
    if (existing) {
      // Keep entitlement/accrual synchronized with current policy while preserving ledger-posted used/pending
      existing.entitledHundredths = entitledH;
      existing.accruedHundredths = accruedH;
      existing.availableHundredths =
        existing.accruedHundredths +
        existing.carriedForwardHundredths -
        existing.usedHundredths -
        existing.pendingHundredths -
        existing.expiredHundredths;
      return existing;
    }

    const usedH = daysToHundredths(params.initialUsedDays ?? 0);
    const pendingH = daysToHundredths(params.initialPendingDays ?? 0);
    const snapshot: LeaveBalanceSnapshot = {
      organizationId: params.organizationId,
      employeeId: params.employeeId,
      leaveTypeCode: params.leaveTypeCode,
      leaveYear: params.leaveYear,
      entitledHundredths: entitledH,
      accruedHundredths: accruedH,
      usedHundredths: usedH,
      pendingHundredths: pendingH,
      availableHundredths: accruedH - usedH - pendingH,
      carriedForwardHundredths: 0,
      expiredHundredths: 0,
    };
    DEMO_LEAVE_BALANCES.set(key, snapshot);

    const openKey = `open-${key}`;
    if (!DEMO_LEAVE_LEDGER.some((e) => e.idempotencyKey === openKey)) {
      DEMO_LEAVE_LEDGER.push({
        id: `led-${crypto.randomUUID().slice(0, 8)}`,
        organizationId: params.organizationId,
        employeeId: params.employeeId,
        leaveTypeCode: params.leaveTypeCode,
        leaveYear: params.leaveYear,
        entryType: "annual_entitlement",
        daysHundredths: accruedH,
        leaveRequestId: null,
        reason: `Initial ${params.leaveYear} entitlement accrual (${params.accrualMethod})`,
        idempotencyKey: openKey,
        createdByUserId: "system_ledger",
        createdAt: new Date().toISOString(),
      });
    }
    return snapshot;
  }

  const sink = params.tx ?? db;
  const [existing] = await sink
    .select()
    .from(leaveBalancesTable)
    .where(
      and(
        eq(leaveBalancesTable.organizationId, params.organizationId),
        eq(leaveBalancesTable.employeeId, params.employeeId),
        eq(leaveBalancesTable.leaveTypeCode, params.leaveTypeCode),
        eq(leaveBalancesTable.leaveYear, params.leaveYear),
      ),
    )
    .limit(1);

  if (existing) {
    return {
      organizationId: existing.organizationId,
      employeeId: existing.employeeId,
      leaveTypeCode: existing.leaveTypeCode,
      leaveYear: existing.leaveYear,
      entitledHundredths: existing.entitledHundredths,
      accruedHundredths: existing.accruedHundredths,
      usedHundredths: existing.usedHundredths,
      pendingHundredths: existing.pendingHundredths,
      availableHundredths: existing.availableHundredths,
      carriedForwardHundredths: existing.carriedForwardHundredths,
      expiredHundredths: existing.expiredHundredths,
    };
  }

  const usedH = daysToHundredths(params.initialUsedDays ?? 0);
  const pendingH = daysToHundredths(params.initialPendingDays ?? 0);
  const availableH = accruedH - usedH - pendingH;

  await sink
    .insert(leaveBalancesTable)
    .values({
      organizationId: params.organizationId,
      employeeId: params.employeeId,
      leaveTypeCode: params.leaveTypeCode,
      leaveYear: params.leaveYear,
      entitledHundredths: entitledH,
      accruedHundredths: accruedH,
      usedHundredths: usedH,
      pendingHundredths: pendingH,
      availableHundredths: availableH,
      carriedForwardHundredths: 0,
      expiredHundredths: 0,
    })
    .onConflictDoNothing();

  await sink
    .insert(leaveTransactionsTable)
    .values({
      organizationId: params.organizationId,
      employeeId: params.employeeId,
      leaveTypeCode: params.leaveTypeCode,
      leaveYear: params.leaveYear,
      entryType: "annual_entitlement",
      daysHundredths: accruedH,
      leaveRequestId: null,
      reason: `Initial ${params.leaveYear} entitlement accrual (${params.accrualMethod})`,
      idempotencyKey: `open-${key}`,
      createdByUserId: "system_ledger",
    })
    .onConflictDoNothing();

  return {
    organizationId: params.organizationId,
    employeeId: params.employeeId,
    leaveTypeCode: params.leaveTypeCode,
    leaveYear: params.leaveYear,
    entitledHundredths: entitledH,
    accruedHundredths: accruedH,
    usedHundredths: usedH,
    pendingHundredths: pendingH,
    availableHundredths: availableH,
    carriedForwardHundredths: 0,
    expiredHundredths: 0,
  };
}

/**
 * Posts an immutable append-only ledger transaction with idempotency protection
 * and atomically updates the authoritative employee leave balance snapshot.
 */
export async function postLeaveLedgerTransaction(params: {
  organizationId: string;
  employeeId: string;
  leaveTypeCode: string;
  leaveYear: number;
  entryType: LeaveLedgerEntryType;
  deltaHundredths: number;
  leaveRequestId?: string | null;
  reason: string;
  idempotencyKey: string;
  createdByUserId: string;
  entitlementDays?: number;
  accrualMethod?: string;
  tx?: typeof db;
}): Promise<{ applied: boolean; balance: LeaveBalanceSnapshot }> {
  const balance = await ensureLeaveBalanceInitialized({
    organizationId: params.organizationId,
    employeeId: params.employeeId,
    leaveTypeCode: params.leaveTypeCode,
    leaveYear: params.leaveYear,
    entitlementDays: params.entitlementDays ?? 21,
    accrualMethod: params.accrualMethod ?? "annual",
    tx: params.tx,
  });

  if (!process.env.DATABASE_URL) {
    if (
      DEMO_LEAVE_LEDGER.some(
        (e) =>
          e.organizationId === params.organizationId &&
          e.idempotencyKey === params.idempotencyKey,
      )
    ) {
      return { applied: false, balance };
    }

    DEMO_LEAVE_LEDGER.unshift({
      id: `led-${crypto.randomUUID().slice(0, 8)}`,
      organizationId: params.organizationId,
      employeeId: params.employeeId,
      leaveTypeCode: params.leaveTypeCode,
      leaveYear: params.leaveYear,
      entryType: params.entryType,
      daysHundredths: params.deltaHundredths,
      leaveRequestId: params.leaveRequestId ?? null,
      reason: params.reason,
      idempotencyKey: params.idempotencyKey,
      createdByUserId: params.createdByUserId,
      createdAt: new Date().toISOString(),
    });

    if (params.entryType === "pending_reservation") {
      balance.pendingHundredths = Math.max(0, balance.pendingHundredths + Math.abs(params.deltaHundredths));
    } else if (params.entryType === "reservation_release") {
      balance.pendingHundredths = Math.max(0, balance.pendingHundredths - Math.abs(params.deltaHundredths));
    } else if (params.entryType === "approved_deduction") {
      balance.usedHundredths = Math.max(0, balance.usedHundredths + Math.abs(params.deltaHundredths));
    } else if (params.entryType === "cancellation_reversal") {
      balance.usedHundredths = Math.max(0, balance.usedHundredths - Math.abs(params.deltaHundredths));
    } else if (params.entryType === "carry_forward_credit") {
      balance.carriedForwardHundredths += params.deltaHundredths;
    } else if (
      params.entryType === "adjustment" ||
      params.entryType === "opening_balance" ||
      params.entryType === "monthly_accrual"
    ) {
      balance.accruedHundredths = Math.max(0, balance.accruedHundredths + params.deltaHundredths);
    }

    balance.availableHundredths =
      balance.accruedHundredths +
      balance.carriedForwardHundredths -
      balance.usedHundredths -
      balance.pendingHundredths -
      balance.expiredHundredths;

    return { applied: true, balance };
  }

  const sink = params.tx ?? db;
  const inserted = await sink
    .insert(leaveTransactionsTable)
    .values({
      organizationId: params.organizationId,
      employeeId: params.employeeId,
      leaveTypeCode: params.leaveTypeCode,
      leaveYear: params.leaveYear,
      entryType: params.entryType,
      daysHundredths: params.deltaHundredths,
      leaveRequestId: params.leaveRequestId ?? null,
      reason: params.reason,
      idempotencyKey: params.idempotencyKey,
      createdByUserId: params.createdByUserId,
    })
    .onConflictDoNothing()
    .returning({ id: leaveTransactionsTable.id });

  if (!inserted.length) {
    return { applied: false, balance };
  }

  if (params.entryType === "pending_reservation") {
    balance.pendingHundredths = Math.max(0, balance.pendingHundredths + Math.abs(params.deltaHundredths));
  } else if (params.entryType === "reservation_release") {
    balance.pendingHundredths = Math.max(0, balance.pendingHundredths - Math.abs(params.deltaHundredths));
  } else if (params.entryType === "approved_deduction") {
    balance.usedHundredths = Math.max(0, balance.usedHundredths + Math.abs(params.deltaHundredths));
  } else if (params.entryType === "cancellation_reversal") {
    balance.usedHundredths = Math.max(0, balance.usedHundredths - Math.abs(params.deltaHundredths));
  } else if (params.entryType === "carry_forward_credit") {
    balance.carriedForwardHundredths += params.deltaHundredths;
  } else if (
    params.entryType === "adjustment" ||
    params.entryType === "opening_balance" ||
    params.entryType === "monthly_accrual"
  ) {
    balance.accruedHundredths = Math.max(0, balance.accruedHundredths + params.deltaHundredths);
  }

  balance.availableHundredths =
    balance.accruedHundredths +
    balance.carriedForwardHundredths -
    balance.usedHundredths -
    balance.pendingHundredths -
    balance.expiredHundredths;

  await sink
    .update(leaveBalancesTable)
    .set({
      accruedHundredths: balance.accruedHundredths,
      usedHundredths: balance.usedHundredths,
      pendingHundredths: balance.pendingHundredths,
      carriedForwardHundredths: balance.carriedForwardHundredths,
      availableHundredths: balance.availableHundredths,
    })
    .where(
      and(
        eq(leaveBalancesTable.organizationId, params.organizationId),
        eq(leaveBalancesTable.employeeId, params.employeeId),
        eq(leaveBalancesTable.leaveTypeCode, params.leaveTypeCode),
        eq(leaveBalancesTable.leaveYear, params.leaveYear),
      ),
    );

  return { applied: true, balance };
}

export async function listLeaveLedgerEntries(params: {
  organizationId: string;
  employeeId?: string;
  leaveYear?: number;
  limit?: number;
}): Promise<LeaveLedgerItem[]> {
  const cap = Math.min(params.limit ?? 100, 500);
  if (!process.env.DATABASE_URL) {
    return DEMO_LEAVE_LEDGER
      .filter(
        (e) =>
          e.organizationId === params.organizationId &&
          (!params.employeeId || e.employeeId === params.employeeId) &&
          (!params.leaveYear || e.leaveYear === params.leaveYear),
      )
      .slice(0, cap);
  }

  const conditions = [eq(leaveTransactionsTable.organizationId, params.organizationId)];
  if (params.employeeId) conditions.push(eq(leaveTransactionsTable.employeeId, params.employeeId));
  if (params.leaveYear) conditions.push(eq(leaveTransactionsTable.leaveYear, params.leaveYear));

  const rows = await db
    .select()
    .from(leaveTransactionsTable)
    .where(and(...conditions))
    .orderBy(desc(leaveTransactionsTable.createdAt))
    .limit(cap);

  return rows.map((r) => ({
    id: r.id,
    organizationId: r.organizationId,
    employeeId: r.employeeId,
    leaveTypeCode: r.leaveTypeCode,
    leaveYear: r.leaveYear,
    entryType: r.entryType as LeaveLedgerEntryType,
    daysHundredths: r.daysHundredths,
    leaveRequestId: r.leaveRequestId,
    reason: r.reason,
    idempotencyKey: r.idempotencyKey,
    createdByUserId: r.createdByUserId,
    createdAt: r.createdAt.toISOString(),
  }));
}
