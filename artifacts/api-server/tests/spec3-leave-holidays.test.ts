import { describe, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../src/app";
import { PEOPLEOS_ORGANIZATION_ID, PEOPLEOS_ROLES } from "../src/middlewares/peopleosAccess";
import { DEMO_EMPLOYEES_LIST } from "../src/routes/peopleos";
import { DEMO_LEAVE_STORE } from "../src/routes/leave";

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

describe("Spec 3 & 6: Kenya Public Holidays Calendar, Leave Preview, Half-Days, Delegated Approvals & Casual Alerts", () => {
  const hrHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec3_hr",
    "x-peopleos-role": PEOPLEOS_ROLES.hrAdmin,
  };

  const empHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec3_emp",
    "x-peopleos-role": PEOPLEOS_ROLES.employee,
  };

  test("Kenya 2026 holidays list loads, allows HR admin custom gazetted holiday upsert/delete, and blocks employee edits", async () => {
    await withServer(async (baseUrl) => {
      const listRes = await fetch(`${baseUrl}/api/leave/holidays`, { headers: empHeaders });
      assert.equal(listRes.status, 200);
      const listBody = (await listRes.json()) as {
        holidays: Array<{ date: string; name: string }>;
      };
      assert.ok(listBody.holidays.some((h) => h.date === "2026-05-01" && h.name.includes("Labour Day")));

      // Employee write forbidden
      const empPost = await fetch(`${baseUrl}/api/leave/holidays`, {
        method: "POST",
        headers: empHeaders,
        body: JSON.stringify({ date: "2026-08-18", name: "Unauthorized Holiday" }),
      });
      assert.equal(empPost.status, 403);

      // HR creates & deletes temporary gazetted holiday
      const hrPost = await fetch(`${baseUrl}/api/leave/holidays`, {
        method: "POST",
        headers: hrHeaders,
        body: JSON.stringify({
          date: "2026-08-18",
          name: "Eid al-Adha Gazetted Test",
          sourceNote: "Kenya Gazette Notice Test",
        }),
      });
      assert.equal(hrPost.status, 201);
      const afterAdd = (await hrPost.json()) as {
        holidays: Array<{ date: string }>;
      };
      assert.ok(afterAdd.holidays.some((h) => h.date === "2026-08-18"));

      const hrDel = await fetch(`${baseUrl}/api/leave/holidays/2026-08-18`, {
        method: "DELETE",
        headers: hrHeaders,
      });
      assert.equal(hrDel.status, 200);
      const afterDel = (await hrDel.json()) as {
        holidays: Array<{ date: string }>;
      };
      assert.ok(!afterDel.holidays.some((h) => h.date === "2026-08-18"));
    });
  });

  test("POST /api/leave/requests/preview excludes Labour Day & weekends, handles half-days, detects conflicts without mutating store", async () => {
    await withServer(async (baseUrl) => {
      const storeCountBefore = DEMO_LEAVE_STORE.length;

      // 2026-04-30 (Thu) to 2026-05-04 (Mon) includes Fri 2026-05-01 (Labour Day) + Sat/Sun -> 2 effective days
      const res1 = await fetch(`${baseUrl}/api/leave/requests/preview`, {
        method: "POST",
        headers: empHeaders,
        body: JSON.stringify({
          employeeId: "10000000-0000-4000-8000-000000000002",
          leaveType: "annual",
          startDate: "2026-04-30",
          endDate: "2026-05-04",
          halfDay: "none",
        }),
      });
      assert.equal(res1.status, 200);
      const p1 = (await res1.json()) as {
        effectiveWorkingDays: number;
        excludedHolidayCount: number;
        excludedHolidays: Array<{ date: string }>;
      };
      assert.equal(p1.excludedHolidayCount, 1);
      assert.equal(p1.excludedHolidays[0]?.date, "2026-05-01");
      assert.equal(p1.effectiveWorkingDays, 2);

      // Single-day morning half-day counts 0.5
      const resHalf = await fetch(`${baseUrl}/api/leave/requests/preview`, {
        method: "POST",
        headers: empHeaders,
        body: JSON.stringify({
          employeeId: "10000000-0000-4000-8000-000000000002",
          leaveType: "annual",
          startDate: "2026-05-04",
          endDate: "2026-05-04",
          halfDay: "am",
        }),
      });
      assert.equal(resHalf.status, 200);
      const pHalf = (await resHalf.json()) as { effectiveWorkingDays: number };
      assert.equal(pHalf.effectiveWorkingDays, 0.5);

      // Department conflict check: derive dates dynamically from seeded leave-003 for ...002 (Formulation); previewing ...010 (Formulation) flags conflict
      const leave003 = DEMO_LEAVE_STORE.find((l) => l.id === "leave-003")!;
      const conflictStart = (
        leave003.startDate instanceof Date
          ? leave003.startDate.toISOString().slice(0, 10)
          : String(leave003.startDate).slice(0, 10)
      );
      const conflictEnd = (
        leave003.endDate instanceof Date
          ? leave003.endDate.toISOString().slice(0, 10)
          : String(leave003.endDate).slice(0, 10)
      );
      const resConflict = await fetch(`${baseUrl}/api/leave/requests/preview`, {
        method: "POST",
        headers: hrHeaders,
        body: JSON.stringify({
          employeeId: "10000000-0000-4000-8000-000000000010",
          leaveType: "annual",
          startDate: conflictStart,
          endDate: conflictEnd,
          halfDay: "none",
        }),
      });
      assert.equal(resConflict.status, 200);
      const pConf = (await resConflict.json()) as {
        departmentConflicts: Array<{ employeeId: string }>;
        minimumCoverWarning: string | null;
      };
      assert.ok(pConf.departmentConflicts.some((c) => c.employeeId === "10000000-0000-4000-8000-000000000002"));
      assert.ok(pConf.minimumCoverWarning !== null);

      // Preview must never mutate DEMO_LEAVE_STORE
      assert.equal(DEMO_LEAVE_STORE.length, storeCountBefore);
    });
  });

  test("Delegated manager approval stamps onBehalfOf on audit log", async () => {
    await withServer(async (baseUrl) => {
      // Seed a temporary pending leave request whose employee reports to ...001 (Achieng Odhiambo)
      const tempReqId = `leave-spec3-${Date.now()}`;
      DEMO_LEAVE_STORE.push({
        id: tempReqId,
        employeeId: "10000000-0000-4000-8000-000000000002", // managerId: ...001
        employeeName: "Mwangi Kariuki",
        leaveType: "annual",
        startDate: new Date("2026-09-14"),
        endDate: new Date("2026-09-15"),
        days: 2,
        reason: "Spec 3 delegation test",
        status: "pending",
        approverId: null,
        decisionComment: null,
        submittedAt: new Date(),
        decidedAt: null,
        isDemo: true,
      });

      try {
        // Seeded active delegation has delegatorEmployeeId: ...001 -> delegateUserId: "user_demo_admin_01"
        const decideRes = await fetch(`${baseUrl}/api/leave-requests/${tempReqId}/decision`, {
          method: "POST",
          headers: {
            ...hrHeaders,
            "x-peopleos-user-id": "user_demo_admin_01",
          },
          body: JSON.stringify({
            decision: "approve",
            comment: "Approved under active delegation",
          }),
        });
        assert.equal(decideRes.status, 200);

        const auditRes = await fetch(`${baseUrl}/api/audit-events?limit=10`, {
          headers: hrHeaders,
        });
        assert.equal(auditRes.status, 200);
        const audits = (await auditRes.json()) as Array<{ targetId: string; summary: string }>;
        assert.ok(
          audits.some(
            (a) => a.targetId === tempReqId && a.summary.includes("on behalf of"),
          ),
        );
      } finally {
        const idx = DEMO_LEAVE_STORE.findIndex((r) => r.id === tempReqId);
        if (idx >= 0) DEMO_LEAVE_STORE.splice(idx, 1);
      }
    });
  });

  test("GET /api/employees/casual-alerts flags casual employees >=75 continuous days toward 90-day limit", async () => {
    const start80DaysAgo = new Date(Date.now() - 80 * 86400000).toISOString().slice(0, 10);
    const tempEmpId = "10000000-0000-4000-8000-999999999001";
    DEMO_EMPLOYEES_LIST.push({
      id: tempEmpId,
      employeeNumber: "REK-CAS-999",
      firstName: "Casual",
      lastName: "Tester",
      preferredName: null,
      workEmail: "casual.tester@rekker-demo.invalid",
      phone: null,
      jobTitle: "Packaging Casual Operative",
      departmentId: "20000000-0000-4000-8000-000000000001",
      departmentName: "Formulation & Filling",
      managerId: "10000000-0000-4000-8000-000000000001",
      managerName: "Achieng Odhiambo",
      location: "Nairobi Production Facility",
      employmentType: "casual",
      status: "active",
      startDate: start80DaysAgo,
      probationEndDate: null,
      contractEndDate: null,
      isDemo: true,
    });

    try {
      await withServer(async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/employees/casual-alerts?thresholdDays=75`, {
          headers: hrHeaders,
        });
        assert.equal(res.status, 200);
        const body = (await res.json()) as {
          thresholdDays: number;
          statutoryLimitDays: number;
          alerts: Array<{ employeeId: string; continuousDays: number; severity: string }>;
        };
        assert.equal(body.thresholdDays, 75);
        assert.equal(body.statutoryLimitDays, 90);
        const found = body.alerts.find((a) => a.employeeId === tempEmpId);
        assert.ok(found);
        assert.ok(found.continuousDays >= 79);
        assert.equal(found.severity, "approaching");
      });
    } finally {
      const idx = DEMO_EMPLOYEES_LIST.findIndex((e) => e.id === tempEmpId);
      if (idx >= 0) DEMO_EMPLOYEES_LIST.splice(idx, 1);
    }
  });
});
