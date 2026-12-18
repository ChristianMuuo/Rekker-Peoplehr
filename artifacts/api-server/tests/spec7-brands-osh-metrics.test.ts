import { describe, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../src/app";
import { PEOPLEOS_ORGANIZATION_ID, PEOPLEOS_ROLES } from "../src/middlewares/peopleosAccess";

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

describe("Spec 2, 7, 8 & 9: Rekker Brands Cost Allocation, Restricted OSH Register & Governed Metrics Layer", () => {
  const hrHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec7_hr",
    "x-peopleos-role": PEOPLEOS_ROLES.hrAdmin,
  };

  const financeHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec7_finance",
    "x-peopleos-role": PEOPLEOS_ROLES.financeManager,
  };

  const empHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec7_employee_01",
    "x-peopleos-role": PEOPLEOS_ROLES.employee,
  };

  const peerEmpHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec7_employee_peer",
    "x-peopleos-role": PEOPLEOS_ROLES.employee,
  };

  test("GET & POST /api/workforce-erp/brands manages Rekker brands with exact zero-drift KES reconciliation", async () => {
    await withServer(async (baseUrl) => {
      const getRes = await fetch(`${baseUrl}/api/workforce-erp/brands`, {
        headers: financeHeaders,
      });
      assert.equal(getRes.status, 200);
      const getBody = (await getRes.json()) as {
        items: Array<{ id: string; name: string; allocationSharePct: number }>;
        costAllocation: {
          exactReconciled: boolean;
          sumAllocatedKes: number;
          totalLabourCostKes: number;
        };
      };
      const names = getBody.items.map((b) => b.name);
      assert.ok(names.includes("Saffron Milan"));
      assert.ok(names.includes("Bio Saff"));
      assert.ok(names.includes("Cornells"));
      assert.ok(names.includes("PetCare"));
      assert.equal(getBody.costAllocation.exactReconciled, true);
      assert.equal(
        getBody.costAllocation.sumAllocatedKes,
        getBody.costAllocation.totalLabourCostKes,
      );

      // Employee cannot mutate brand weights
      const empDeny = await fetch(`${baseUrl}/api/workforce-erp/brands`, {
        method: "POST",
        headers: empHeaders,
        body: JSON.stringify({
          id: "brand-saffron-milan",
          code: "SM",
          name: "Saffron Milan",
          category: "Personal Care & Beauty",
          allocationSharePct: 40,
          primarySite: "Nairobi Production Facility",
        }),
      });
      assert.equal(empDeny.status, 403);

      // Update sharePct and verify reconciliation stays exact
      const postRes = await fetch(`${baseUrl}/api/workforce-erp/brands`, {
        method: "POST",
        headers: hrHeaders,
        body: JSON.stringify({
          id: "brand-saffron-milan",
          code: "SM",
          name: "Saffron Milan",
          category: "Personal Care & Beauty",
          allocationSharePct: 40,
          primarySite: "Nairobi Production Facility",
        }),
      });
      assert.equal(postRes.status, 201);
      const updated = (await postRes.json()) as {
        costAllocation: { exactReconciled: boolean; sumAllocatedKes: number; totalLabourCostKes: number };
      };
      assert.equal(updated.costAllocation.exactReconciled, true);
      assert.equal(
        updated.costAllocation.sumAllocatedKes,
        updated.costAllocation.totalLabourCostKes,
      );

      // Restore original 35%
      await fetch(`${baseUrl}/api/workforce-erp/brands`, {
        method: "POST",
        headers: hrHeaders,
        body: JSON.stringify({
          id: "brand-saffron-milan",
          code: "SM",
          name: "Saffron Milan",
          category: "Personal Care & Beauty",
          allocationSharePct: 35,
          primarySite: "Nairobi Production Facility",
        }),
      });
    });
  });

  test("OSH register allows self-reporting, isolates colleagues' incidents from employees, and restricts closure to osh:write", async () => {
    await withServer(async (baseUrl) => {
      // Employee reports near miss
      const createRes = await fetch(`${baseUrl}/api/workforce-erp/osh`, {
        method: "POST",
        headers: empHeaders,
        body: JSON.stringify({
          site: "Nairobi Production Facility",
          departmentName: "Formulation & Filling",
          category: "near_miss",
          severity: "medium",
          title: "Loose safety guard latch on Mixing Vat 4",
          description: "Interlock latch vibrated loose during pre-run check.",
          immediateAction: "Halted vat startup and tagged Maintenance.",
          reportedByName: "Spec7 Employee",
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as { id: string; status: string };
      assert.equal(created.status, "reported");

      // Reporting employee sees own incident but NOT seeded employee_01/warehouse incidents from other users
      const reporterView = await fetch(`${baseUrl}/api/workforce-erp/osh`, {
        headers: empHeaders,
      });
      assert.equal(reporterView.status, 200);
      const reporterBody = (await reporterView.json()) as {
        scope: string;
        items: Array<{ id: string }>;
      };
      assert.equal(reporterBody.scope, "self_reported_only");
      assert.ok(reporterBody.items.some((i) => i.id === created.id));

      // A different peer employee CANNOT see the newly reported incident
      const peerView = await fetch(`${baseUrl}/api/workforce-erp/osh`, {
        headers: peerEmpHeaders,
      });
      assert.equal(peerView.status, 200);
      const peerBody = (await peerView.json()) as { items: Array<{ id: string }> };
      assert.ok(!peerBody.items.some((i) => i.id === created.id));

      // Employee cannot update/close OSH status
      const empPatch = await fetch(`${baseUrl}/api/workforce-erp/osh/${created.id}`, {
        method: "PATCH",
        headers: empHeaders,
        body: JSON.stringify({ status: "closed" }),
      });
      assert.equal(empPatch.status, 403);

      // HR Admin sees organization scope and closes the incident
      const hrView = await fetch(`${baseUrl}/api/workforce-erp/osh`, { headers: hrHeaders });
      assert.equal(hrView.status, 200);
      const hrBody = (await hrView.json()) as { scope: string; items: Array<{ id: string }> };
      assert.equal(hrBody.scope, "organization");
      assert.ok(hrBody.items.some((i) => i.id === created.id));

      const closeRes = await fetch(`${baseUrl}/api/workforce-erp/osh/${created.id}`, {
        method: "PATCH",
        headers: hrHeaders,
        body: JSON.stringify({
          status: "closed",
          correctiveOwner: "Maintenance Lead",
        }),
      });
      assert.equal(closeRes.status, 200);
      const closed = (await closeRes.json()) as { status: string; closedAt: string | null };
      assert.equal(closed.status, "closed");
      assert.ok(closed.closedAt !== null);
    });
  });

  test("Governed metrics catalog & compute enforce RBAC, provenance metadata & minimumGroupSize suppression", async () => {
    await withServer(async (baseUrl) => {
      const catRes = await fetch(`${baseUrl}/api/metrics/catalog`, { headers: hrHeaders });
      assert.equal(catRes.status, 200);
      const cat = (await catRes.json()) as { items: Array<{ id: string }> };
      assert.equal(cat.items.length, 9);

      // Permission gating: employee cannot compute payroll_gross_monthly_kes
      const denied = await fetch(
        `${baseUrl}/api/metrics/compute/payroll_gross_monthly_kes`,
        { headers: empHeaders },
      );
      assert.equal(denied.status, 403);

      // Provenance verification on workforce_headcount_total
      const headcountRes = await fetch(
        `${baseUrl}/api/metrics/compute/workforce_headcount_total`,
        { headers: hrHeaders },
      );
      assert.equal(headcountRes.status, 200);
      const headcount = (await headcountRes.json()) as {
        value: number | null;
        suppressedSmallGroup: boolean;
        breakdown: Array<{ label: string; suppressed?: boolean }>;
        provenance: {
          metricIds: string[];
          asOf: string;
          rowCount: number;
          minimumGroupSizeEnforced: number;
          sourceMode: string;
        };
      };
      assert.ok(headcount.value !== null && headcount.value >= 10);
      assert.deepEqual(headcount.provenance.metricIds, ["workforce_headcount_total"]);
      assert.ok(headcount.provenance.asOf.length > 10);
      assert.ok(headcount.provenance.minimumGroupSizeEnforced >= 3);

      // Small-group suppression when filtering by single-person department ("Finance & Supply Chain", 1 employee < minimumGroupSize 5)
      const smallGroupRes = await fetch(
        `${baseUrl}/api/metrics/compute/workforce_headcount_total?department=${encodeURIComponent("Finance & Supply Chain")}`,
        { headers: hrHeaders },
      );
      assert.equal(smallGroupRes.status, 200);
      const smallGroup = (await smallGroupRes.json()) as {
        value: number | null;
        suppressedSmallGroup: boolean;
        suppressionReason?: string;
      };
      assert.equal(smallGroup.suppressedSmallGroup, true);
      assert.equal(smallGroup.value, null);
      assert.ok(smallGroup.suppressionReason?.includes("minimumGroupSize"));
    });
  });
});
