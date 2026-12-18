import { describe, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../src/app";
import { PEOPLEOS_ORGANIZATION_ID, PEOPLEOS_ROLES } from "../src/middlewares/peopleosAccess";
import { computeBlindIndex } from "../src/lib/security";
import { resolveReportingTreeIds } from "../src/lib/authorization";
import { DEMO_AUDIT_STORE, verifyAuditChain } from "../src/lib/auditService";

async function withServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Spec 1: @workspace/authz, Multi-Hop Reporting Tree, Delegations, Blind Index & SHA-256 Audit Chain", () => {
  const adminHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec1_admin",
    "x-peopleos-role": PEOPLEOS_ROLES.hrAdmin,
  };

  const deptMgrHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec1_dept_mgr",
    "x-peopleos-role": PEOPLEOS_ROLES.departmentManager,
  };

  const employeeHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec1_emp",
    "x-peopleos-role": PEOPLEOS_ROLES.employee,
  };

  test("GET /api/auth/permissions returns @workspace/authz capabilities & scopes without role-guessing", async () => {
    await withServer(async (baseUrl) => {
      const adminRes = await fetch(`${baseUrl}/api/auth/permissions`, { headers: adminHeaders });
      assert.equal(adminRes.status, 200);
      const adminBody = (await adminRes.json()) as {
        role: string;
        defaultScope: string;
        permissions: string[];
        sodConflicts: unknown[];
      };
      assert.equal(adminBody.role, PEOPLEOS_ROLES.hrAdmin);
      assert.equal(adminBody.defaultScope, "all");
      assert.ok(adminBody.permissions.includes("audit:verify"));
      assert.ok(adminBody.permissions.includes("employees:read_sensitive"));

      const empRes = await fetch(`${baseUrl}/api/auth/permissions`, { headers: employeeHeaders });
      assert.equal(empRes.status, 200);
      const empBody = (await empRes.json()) as {
        defaultScope: string;
        permissions: string[];
      };
      assert.equal(empBody.defaultScope, "self");
      assert.ok(!empBody.permissions.includes("payroll:approve"));
      assert.ok(!empBody.permissions.includes("audit:read"));
    });
  });

  test("GET /api/admin/access-report enforces AUDIT_READ permission & returns SoD conflict matrix", async () => {
    await withServer(async (baseUrl) => {
      const denied = await fetch(`${baseUrl}/api/admin/access-report`, { headers: employeeHeaders });
      assert.equal(denied.status, 403);

      const ok = await fetch(`${baseUrl}/api/admin/access-report`, { headers: adminHeaders });
      assert.equal(ok.status, 200);
      const body = (await ok.json()) as {
        roles: Array<{ role: string; canReadSensitivePii: boolean }>;
        sodConflictRules: Array<{ id: string }>;
      };
      assert.ok(body.roles.length >= 10);
      assert.ok(body.sodConflictRules.length >= 3);
      assert.ok(body.roles.some((r) => r.role === PEOPLEOS_ROLES.hrAdmin && r.canReadSensitivePii));
    });
  });

  test("Multi-hop reporting tree isolation allows 2nd-level report (010) for 001 and blocks peer (005)", async () => {
    // Pure cycle-safe tree resolution
    const tree = resolveReportingTreeIds(
      [
        { id: "a", managerId: null },
        { id: "b", managerId: "a" },
        { id: "c", managerId: "b" },
        { id: "cycle1", managerId: "cycle2" },
        { id: "cycle2", managerId: "cycle1" },
      ],
      "a",
    );
    assert.ok(tree.has("b"));
    assert.ok(tree.has("c"));
    assert.ok(!tree.has("cycle1"));

    // Live HTTP test: deptMgr is linked to ...001; ...010 reports to ...002 who reports to ...001
    await withServer(async (baseUrl) => {
      const indirectRes = await fetch(
        `${baseUrl}/api/employees/10000000-0000-4000-8000-000000000010/profile-360`,
        { headers: deptMgrHeaders },
      );
      assert.equal(indirectRes.status, 200);

      const peerRes = await fetch(
        `${baseUrl}/api/employees/10000000-0000-4000-8000-000000000005/profile-360`,
        { headers: deptMgrHeaders },
      );
      assert.equal(peerRes.status, 403);
    });
  });

  test("Delegations reject self-delegation and circular delegation, allow creation & revocation", async () => {
    await withServer(async (baseUrl) => {
      const futureStart = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
      const futureMidStart = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      const futureMidEnd = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
      const futureEnd = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);

      // Self-delegation blocked
      const selfRes = await fetch(`${baseUrl}/api/me/delegations`, {
        method: "POST",
        headers: deptMgrHeaders,
        body: JSON.stringify({
          delegateUserId: "user_spec1_dept_mgr",
          delegateName: "Self",
          scope: "leave_approvals",
          startsAt: futureStart,
          endsAt: futureEnd,
          reason: "Invalid self delegation",
        }),
      });
      assert.equal(selfRes.status, 400);

      // Employee lacks delegations:manage permission
      const empDeny = await fetch(`${baseUrl}/api/me/delegations`, {
        method: "POST",
        headers: employeeHeaders,
        body: JSON.stringify({
          delegateUserId: "user_spec1_other",
          delegateName: "Other",
          scope: "leave_approvals",
          startsAt: futureStart,
          endsAt: futureEnd,
          reason: "Unauthorized",
        }),
      });
      assert.equal(empDeny.status, 403);

      // Valid manager -> peer delegation
      const createRes = await fetch(`${baseUrl}/api/me/delegations`, {
        method: "POST",
        headers: deptMgrHeaders,
        body: JSON.stringify({
          delegateUserId: "user_spec1_delegate_b",
          delegateName: "Juma Omondi",
          scope: "leave_approvals",
          startsAt: futureStart,
          endsAt: futureEnd,
          reason: "Site inspection travel cover",
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as { id: string; status: string };
      assert.equal(created.status, "active");

      // Circular B -> A delegation in overlapping window must fail
      const circularRes = await fetch(`${baseUrl}/api/me/delegations`, {
        method: "POST",
        headers: {
          ...deptMgrHeaders,
          "x-peopleos-user-id": "user_spec1_delegate_b",
        },
        body: JSON.stringify({
          delegateUserId: "user_spec1_dept_mgr",
          delegateName: "Achieng",
          scope: "leave_approvals",
          startsAt: futureMidStart,
          endsAt: futureMidEnd,
          reason: "Circular attempt",
        }),
      });
      assert.equal(circularRes.status, 400);

      // Revoke delegation
      const revokeRes = await fetch(`${baseUrl}/api/me/delegations/${created.id}/revoke`, {
        method: "POST",
        headers: deptMgrHeaders,
      });
      assert.equal(revokeRes.status, 200);
      const revoked = (await revokeRes.json()) as { status: string };
      assert.equal(revoked.status, "revoked");
    });
  });

  test("computeBlindIndex produces deterministic HMAC lookup tokens without exposing plaintext", () => {
    const a1 = computeBlindIndex("A001234567Z", "kra_pin");
    const a2 = computeBlindIndex("a001234567z", "kra_pin");
    const b = computeBlindIndex("A999999999K", "kra_pin");
    assert.equal(a1, a2);
    assert.notEqual(a1, b);
    assert.ok(a1.length >= 32);
    assert.ok(!a1.includes("A001234567Z"));
  });

  test("SHA-256 audit hash-chain verification passes on valid chain, detects tampering, and logs sensitive PII reads", async () => {
    await withServer(async (baseUrl) => {
      // Trigger a sensitive profile read first
      const pRes = await fetch(
        `${baseUrl}/api/employees/10000000-0000-4000-8000-000000000002/profile-360`,
        { headers: adminHeaders },
      );
      assert.equal(pRes.status, 200);

      const sensRes = await fetch(`${baseUrl}/api/admin/sensitive-access`, {
        headers: adminHeaders,
      });
      assert.equal(sensRes.status, 200);
      const sensBody = (await sensRes.json()) as {
        items: Array<{ targetEmployeeId: string; fieldsAccessed: string[] }>;
      };
      assert.ok(
        sensBody.items.some(
          (i) =>
            i.targetEmployeeId === "10000000-0000-4000-8000-000000000002" &&
            i.fieldsAccessed.includes("kraPin"),
        ),
      );

      // Verify hash chain over API
      const verifyRes = await fetch(`${baseUrl}/api/admin/audit/verify`, {
        headers: adminHeaders,
      });
      assert.equal(verifyRes.status, 200);
      const verified = (await verifyRes.json()) as {
        valid: boolean;
        checkedCount: number;
      };
      assert.equal(verified.valid, true);
      assert.ok(verified.checkedCount >= 3);

      // Tamper detection unit check on cloned snapshot
      const tamperedCopy = DEMO_AUDIT_STORE.filter(
        (e) => e.organizationId === PEOPLEOS_ORGANIZATION_ID,
      ).map((e) => ({ ...e }));
      tamperedCopy[0]!.summary = "TAMPERED_SUMMARY_VALUE";
      const tamperResult = verifyAuditChain(PEOPLEOS_ORGANIZATION_ID, tamperedCopy);
      assert.equal(tamperResult.valid, false);
      assert.ok(tamperResult.reason?.includes("tamper detected"));
    });
  });
});
