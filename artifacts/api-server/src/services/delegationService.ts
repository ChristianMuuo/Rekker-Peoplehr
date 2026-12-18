import crypto from "node:crypto";
import { recordAuditEvent } from "../lib/auditService";
import { sanitizeText } from "../lib/security";

export interface ApprovalDelegation {
  id: string;
  organizationId: string;
  delegatorUserId: string;
  delegatorRole: string;
  delegatorEmployeeId: string | null;
  delegatorName: string;
  delegateUserId: string;
  delegateEmployeeId: string | null;
  delegateName: string;
  scope: "leave_approvals" | "all_manager_approvals";
  startsAt: string;
  endsAt: string;
  reason: string;
  status: "active" | "revoked" | "expired";
  createdAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
}

const DELEGATION_STORE = new Map<string, ApprovalDelegation[]>();

function ensureSeededDelegations(organizationId: string): ApprovalDelegation[] {
  if (!DELEGATION_STORE.has(organizationId)) {
    DELEGATION_STORE.set(organizationId, [
      {
        id: "del-demo-001",
        organizationId,
        delegatorUserId: "user_demo_manager_01",
        delegatorRole: "hr_manager",
        delegatorEmployeeId: "10000000-0000-4000-8000-000000000001",
        delegatorName: "Achieng Odhiambo",
        delegateUserId: "user_demo_admin_01",
        delegateEmployeeId: "10000000-0000-4000-8000-000000000007",
        delegateName: "David Kibet",
        scope: "leave_approvals",
        startsAt: "2026-03-01",
        endsAt: "2026-12-31",
        reason: "Out-of-office production line inspection cover",
        status: "active",
        createdAt: "2026-03-01T08:00:00.000Z",
        revokedAt: null,
        revokedBy: null,
      },
    ]);
  }
  return DELEGATION_STORE.get(organizationId)!;
}

export function listDelegationsForOrg(organizationId: string): ApprovalDelegation[] {
  const list = ensureSeededDelegations(organizationId);
  const todayIso = new Date().toISOString().slice(0, 10);
  for (const item of list) {
    if (item.status === "active" && item.endsAt < todayIso) {
      item.status = "expired";
    }
  }
  return list;
}

export function listDelegationsForUser(
  organizationId: string,
  userId: string,
): {
  granted: ApprovalDelegation[];
  received: ApprovalDelegation[];
} {
  const all = listDelegationsForOrg(organizationId);
  return {
    granted: all.filter((d) => d.delegatorUserId === userId),
    received: all.filter((d) => d.delegateUserId === userId && d.status === "active"),
  };
}

export async function createDelegation(params: {
  organizationId: string;
  delegatorUserId: string;
  delegatorRole: string;
  delegatorEmployeeId: string | null;
  delegatorName: string;
  delegateUserId: string;
  delegateEmployeeId?: string | null;
  delegateName: string;
  scope?: "leave_approvals" | "all_manager_approvals";
  startsAt: string;
  endsAt: string;
  reason: string;
}): Promise<ApprovalDelegation> {
  if (!params.delegateUserId || params.delegateUserId === params.delegatorUserId) {
    throw new Error("Self-delegation is prohibited; choose another manager or officer.");
  }
  if (!params.startsAt || !params.endsAt || params.endsAt < params.startsAt) {
    throw new Error("Delegation end date must be on or after start date.");
  }
  const cleanReason = sanitizeText(params.reason, 300);
  if (!cleanReason) {
    throw new Error("A business justification is required when creating an approval delegation.");
  }

  const all = listDelegationsForOrg(params.organizationId);
  // Prevent reciprocal active delegation cycles (A -> B while B -> A is active)
  const circular = all.some(
    (d) =>
      d.status === "active" &&
      d.delegatorUserId === params.delegateUserId &&
      d.delegateUserId === params.delegatorUserId &&
      d.startsAt <= params.endsAt &&
      d.endsAt >= params.startsAt,
  );
  if (circular) {
    throw new Error("Circular delegation detected: the selected delegate already delegates back to you in that window.");
  }

  const created: ApprovalDelegation = {
    id: `del-${crypto.randomUUID().slice(0, 10)}`,
    organizationId: params.organizationId,
    delegatorUserId: params.delegatorUserId,
    delegatorRole: params.delegatorRole,
    delegatorEmployeeId: params.delegatorEmployeeId,
    delegatorName: sanitizeText(params.delegatorName, 120),
    delegateUserId: sanitizeText(params.delegateUserId, 128),
    delegateEmployeeId: params.delegateEmployeeId ?? null,
    delegateName: sanitizeText(params.delegateName, 120) || params.delegateUserId,
    scope: params.scope ?? "leave_approvals",
    startsAt: params.startsAt.slice(0, 10),
    endsAt: params.endsAt.slice(0, 10),
    reason: cleanReason,
    status: "active",
    createdAt: new Date().toISOString(),
    revokedAt: null,
    revokedBy: null,
  };

  all.unshift(created);

  await recordAuditEvent({
    organizationId: params.organizationId,
    actorUserId: params.delegatorUserId,
    actor: params.delegatorRole,
    action: "DELEGATION_CREATED",
    targetType: "approval_delegation",
    targetId: created.id,
    summary: `Delegated ${created.scope} from ${created.delegatorName} to ${created.delegateName} (${created.startsAt} to ${created.endsAt})`,
    critical: true,
    isDemo: !process.env.DATABASE_URL,
  });

  return created;
}

export async function revokeDelegation(params: {
  organizationId: string;
  delegationId: string;
  actorUserId: string;
  actorRole: string;
  allowAdminOverride?: boolean;
}): Promise<ApprovalDelegation | null> {
  const all = listDelegationsForOrg(params.organizationId);
  const target = all.find((d) => d.id === params.delegationId);
  if (!target) return null;

  if (
    target.delegatorUserId !== params.actorUserId &&
    !params.allowAdminOverride
  ) {
    throw new Error("Only the delegator or an HR/System administrator can revoke this delegation.");
  }

  target.status = "revoked";
  target.revokedAt = new Date().toISOString();
  target.revokedBy = params.actorUserId;

  await recordAuditEvent({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actor: params.actorRole,
    action: "DELEGATION_REVOKED",
    targetType: "approval_delegation",
    targetId: target.id,
    summary: `Revoked delegation ${target.id} (${target.delegatorName} -> ${target.delegateName})`,
    critical: true,
    isDemo: !process.env.DATABASE_URL,
  });

  return target;
}

export function findActiveDelegatorForDelegate(
  organizationId: string,
  delegateUserId: string,
  targetManagerEmployeeId: string | null | undefined,
  asOfDate: string = new Date().toISOString().slice(0, 10),
): ApprovalDelegation | null {
  if (!targetManagerEmployeeId) return null;
  const all = listDelegationsForOrg(organizationId);
  return (
    all.find(
      (d) =>
        d.status === "active" &&
        d.delegateUserId === delegateUserId &&
        d.delegatorEmployeeId === targetManagerEmployeeId &&
        d.startsAt <= asOfDate &&
        d.endsAt >= asOfDate,
    ) ?? null
  );
}
