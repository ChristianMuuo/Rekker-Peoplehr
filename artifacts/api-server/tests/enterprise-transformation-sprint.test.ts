import { describe, test } from "node:test";
import assert from "node:assert";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../src/app";
import { PEOPLEOS_ORGANIZATION_ID, PEOPLEOS_ROLES } from "../src/middlewares/peopleosAccess";
import {
  derivePayrollRunStatusFromDisbursements,
  normalizeKenyanMsisdn,
} from "../src/lib/mpesaService";
import { validateRuntimeEnvironment } from "../src/config/env";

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

describe("Rekker PeopleOS — Enterprise Transformation Integration & Security Verification", () => {
  const hrAdminHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_et_hr_admin",
    "x-peopleos-role": PEOPLEOS_ROLES.hrAdmin,
  };

  const financeHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_et_finance_mgr",
    "x-peopleos-role": PEOPLEOS_ROLES.financeManager,
  };

  const deptManagerHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_et_dept_mgr",
    "x-peopleos-role": PEOPLEOS_ROLES.departmentManager,
  };

  const employeeHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_et_employee_01",
    "x-peopleos-role": PEOPLEOS_ROLES.employee,
  };

  const foreignTenantHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": "tenant-isolation-foreign-org",
    "x-peopleos-user-id": "user_foreign_admin",
    "x-peopleos-role": PEOPLEOS_ROLES.hrAdmin,
  };

  test("1. Leave Ledger: admin adjustment enforces idempotency, blocks employees, and exposes Kenya statutory references", async () => {
    await withServer(async (baseUrl) => {
      const targetEmp = "10000000-0000-4000-8000-000000000004";
      const leaveYear = new Date().getUTCFullYear();
      const idempotencyKey = `test-adj-${Date.now()}`;

      // Employee cannot adjust leave ledger
      const forbiddenRes = await fetch(`${baseUrl}/api/leave/ledger/adjust`, {
        method: "POST",
        headers: employeeHeaders,
        body: JSON.stringify({
          employeeId: targetEmp,
          leaveTypeCode: "annual",
          leaveYear,
          deltaDays: 2,
          reason: "Unauthorized self-credit attempt",
        }),
      });
      assert.strictEqual(forbiddenRes.status, 403);

      // HR Admin applies carry-forward credit
      const adjustRes = await fetch(`${baseUrl}/api/leave/ledger/adjust`, {
        method: "POST",
        headers: hrAdminHeaders,
        body: JSON.stringify({
          employeeId: targetEmp,
          leaveTypeCode: "annual",
          leaveYear,
          entryType: "carry_forward_credit",
          deltaDays: 3,
          reason: "Approved prior-year carry forward days",
          idempotencyKey,
        }),
      });
      assert.strictEqual(adjustRes.status, 201);
      const adjustJson = (await adjustRes.json()) as {
        applied: boolean;
        balance: { carriedForwardDays: number; availableDays: number };
      };
      assert.strictEqual(adjustJson.applied, true);
      assert.ok(adjustJson.balance.carriedForwardDays >= 3);

      // Replaying exact same idempotencyKey does NOT double-credit
      const replayRes = await fetch(`${baseUrl}/api/leave/ledger/adjust`, {
        method: "POST",
        headers: hrAdminHeaders,
        body: JSON.stringify({
          employeeId: targetEmp,
          leaveTypeCode: "annual",
          leaveYear,
          entryType: "carry_forward_credit",
          deltaDays: 3,
          reason: "Approved prior-year carry forward days",
          idempotencyKey,
        }),
      });
      assert.strictEqual(replayRes.status, 200);
      const replayJson = (await replayRes.json()) as {
        applied: boolean;
        balance: { availableDays: number };
      };
      assert.strictEqual(replayJson.applied, false);
      assert.strictEqual(
        replayJson.balance.availableDays,
        adjustJson.balance.availableDays,
      );

      // Ledger history & statutory reference check
      const ledgerRes = await fetch(
        `${baseUrl}/api/leave/ledger?employeeId=${targetEmp}`,
        { headers: hrAdminHeaders },
      );
      assert.strictEqual(ledgerRes.status, 200);
      const ledgerJson = (await ledgerRes.json()) as { items: Array<{ idempotencyKey: string | null }> };
      assert.ok(ledgerJson.items.some((e) => e.idempotencyKey === idempotencyKey));

      const statRefRes = await fetch(`${baseUrl}/api/leave/statutory-reference`, {
        headers: hrAdminHeaders,
      });
      assert.strictEqual(statRefRes.status, 200);
      const statJson = (await statRefRes.json()) as {
        jurisdiction: string;
        statutoryMinimums: Array<{ code: string; minimumDays: number }>;
      };
      assert.strictEqual(statJson.jurisdiction, "Kenya");
      assert.ok(statJson.statutoryMinimums.some((m) => m.code === "annual" && m.minimumDays === 21));
    });
  });

  test("2. Unified Approvals Inbox & Finance Reimbursement controls enforce separation of duties", async () => {
    await withServer(async (baseUrl) => {
      const inboxRes = await fetch(`${baseUrl}/api/approvals/inbox`, {
        headers: financeHeaders,
      });
      assert.strictEqual(inboxRes.status, 200);
      const inboxJson = (await inboxRes.json()) as {
        items: Array<{ id: string; category: string }>;
        countsByCategory: Record<string, number>;
      };
      assert.ok(Array.isArray(inboxJson.items));
      assert.ok(inboxJson.items.some((i) => i.category === "expense"));

      // Submit a fresh expense claim for clean isolated verification
      const createExpRes = await fetch(`${baseUrl}/api/expenses`, {
        method: "POST",
        headers: hrAdminHeaders,
        body: JSON.stringify({
          employeeId: "10000000-0000-4000-8000-000000000003",
          title: "Nairobi Plant Spare Filter Purchase",
          category: "Operations & Lab",
          amountKes: 9500,
          receiptReference: "KRA-ETR-ET-009",
        }),
      });
      assert.strictEqual(createExpRes.status, 201);
      const createdExp = (await createExpRes.json()) as { id: string };

      // Department manager CANNOT mark expense reimbursed (must be finance/payroll/admin)
      const deptApproveRes = await fetch(
        `${baseUrl}/api/approvals/inbox/expense/${createdExp.id}/decision`,
        {
          method: "POST",
          headers: deptManagerHeaders,
          body: JSON.stringify({ decision: "approve", comment: "Verified operational need" }),
        },
      );
      assert.strictEqual(deptApproveRes.status, 200);

      const deptReimburseRes = await fetch(
        `${baseUrl}/api/approvals/inbox/expense/${createdExp.id}/decision`,
        {
          method: "POST",
          headers: deptManagerHeaders,
          body: JSON.stringify({
            decision: "reimburse",
            paymentReference: "MPESA-UNAUTHORIZED-01",
            paymentChannel: "mpesa_b2c",
          }),
        },
      );
      assert.strictEqual(deptReimburseRes.status, 403);

      // Finance manager CANNOT reimburse without verified paymentReference
      const missingRefRes = await fetch(
        `${baseUrl}/api/approvals/inbox/expense/${createdExp.id}/decision`,
        {
          method: "POST",
          headers: financeHeaders,
          body: JSON.stringify({ decision: "reimburse" }),
        },
      );
      assert.strictEqual(missingRefRes.status, 400);

      // Finance manager records verified payment reference -> succeeds
      const paidRes = await fetch(
        `${baseUrl}/api/approvals/inbox/expense/${createdExp.id}/decision`,
        {
          method: "POST",
          headers: financeHeaders,
          body: JSON.stringify({
            decision: "reimburse",
            paymentReference: "RLK98MPESA01",
            paymentChannel: "mpesa_b2c",
            comment: "Paid via Safaricom B2C",
          }),
        },
      );
      assert.strictEqual(paidRes.status, 200);
      const paidJson = (await paidRes.json()) as { result: { status: string; paymentReference: string } };
      assert.strictEqual(paidJson.result.status, "reimbursed");
      assert.strictEqual(paidJson.result.paymentReference, "RLK98MPESA01");
    });
  });

  test("3. Attendance duplicate clock-in protection returns 409 CONFLICT", async () => {
    await withServer(async (baseUrl) => {
      const empId = "10000000-0000-4000-8000-000000000008";
      const firstClock = await fetch(`${baseUrl}/api/attendance/clock-in`, {
        method: "POST",
        headers: hrAdminHeaders,
        body: JSON.stringify({ employeeId: empId, shiftName: "Day Shift" }),
      });
      assert.strictEqual(firstClock.status, 201);

      const duplicateClock = await fetch(`${baseUrl}/api/attendance/clock-in`, {
        method: "POST",
        headers: hrAdminHeaders,
        body: JSON.stringify({ employeeId: empId, shiftName: "Day Shift" }),
      });
      assert.strictEqual(duplicateClock.status, 409);
      const dupJson = (await duplicateClock.json()) as { code: string };
      assert.strictEqual(dupJson.code, "DUPLICATE_ACTIVE_CLOCK_IN");
    });
  });

  test("4. Client Setup Wizard returns 8 steps, audits validation, and enforces RBAC", async () => {
    await withServer(async (baseUrl) => {
      const deniedRes = await fetch(`${baseUrl}/api/setup/status`, {
        headers: employeeHeaders,
      });
      assert.strictEqual(deniedRes.status, 403);

      const statusRes = await fetch(`${baseUrl}/api/setup/status`, {
        headers: hrAdminHeaders,
      });
      assert.strictEqual(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as {
        totalSteps: number;
        steps: Array<{ id: string }>;
      };
      assert.strictEqual(statusJson.totalSteps, 8);
      assert.ok(statusJson.steps.some((s) => s.id === "statutory_payroll"));

      const badStepRes = await fetch(`${baseUrl}/api/setup/validate-step/unknown_step`, {
        method: "POST",
        headers: hrAdminHeaders,
        body: JSON.stringify({}),
      });
      assert.strictEqual(badStepRes.status, 400);

      const okStepRes = await fetch(`${baseUrl}/api/setup/validate-step/company`, {
        method: "POST",
        headers: hrAdminHeaders,
        body: JSON.stringify({}),
      });
      assert.strictEqual(okStepRes.status, 200);
    });
  });

  test("5. Cross-tenant negative isolation & M-Pesa phone / disbursement status invariants", async () => {
    // M-Pesa validation never invents a default phone
    assert.strictEqual(normalizeKenyanMsisdn(null), "");
    assert.strictEqual(normalizeKenyanMsisdn("0712345678"), "254712345678");
    assert.strictEqual(
      derivePayrollRunStatusFromDisbursements(["failed", "failed"]),
      "disbursement_failed",
    );
    assert.strictEqual(
      derivePayrollRunStatusFromDisbursements(["disbursed", "queued"]),
      "processing_disbursement",
    );
    assert.strictEqual(
      derivePayrollRunStatusFromDisbursements(["disbursed", "failed"]),
      "partially_disbursed",
    );
    assert.strictEqual(
      derivePayrollRunStatusFromDisbursements(["disbursed", "disbursed"]),
      "disbursed",
    );

    await withServer(async (baseUrl) => {
      // Foreign tenant cannot see Rekker Demo expenses or approve items in rekker-demo
      const foreignInboxRes = await fetch(`${baseUrl}/api/approvals/inbox`, {
        headers: foreignTenantHeaders,
      });
      assert.strictEqual(foreignInboxRes.status, 200);
      const foreignInbox = (await foreignInboxRes.json()) as {
        items: Array<{ id: string }>;
      };
      assert.strictEqual(
        foreignInbox.items.some((i) => i.id === "exp-001"),
        false,
      );

      // Foreign tenant attempting to approve rekker-demo expense fails with 404
      const crossTenantApprove = await fetch(
        `${baseUrl}/api/approvals/inbox/expense/exp-001/decision`,
        {
          method: "POST",
          headers: foreignTenantHeaders,
          body: JSON.stringify({ decision: "approve" }),
        },
      );
      assert.strictEqual(crossTenantApprove.status, 404);

      // Audit chain integrity endpoint verifies hash chain
      const chainRes = await fetch(`${baseUrl}/api/audit-events/verify-chain`, {
        headers: hrAdminHeaders,
      });
      assert.strictEqual(chainRes.status, 200);
      const chainJson = (await chainRes.json()) as { valid: boolean };
      assert.strictEqual(chainJson.valid, true);
    });
  });

  test("6. ML overview avoids fabricated baseline metrics before evaluation and updates after real inference", async () => {
    await withServer(async (baseUrl) => {
      const overviewBeforeRes = await fetch(`${baseUrl}/api/ml/overview`, {
        headers: hrAdminHeaders,
      });
      assert.strictEqual(overviewBeforeRes.status, 200);
      const overviewBefore = (await overviewBeforeRes.json()) as {
        analyticsMode: string;
        models: { attrition: { evaluationMetrics: unknown; status: string } };
      };
      assert.strictEqual(overviewBefore.analyticsMode, "NOT_YET_EVALUATED");
      assert.strictEqual(overviewBefore.models.attrition.evaluationMetrics, null);
      assert.strictEqual(overviewBefore.models.attrition.status, "awaiting_run");

      // Execute real Python attrition inference
      const predRes = await fetch(`${baseUrl}/api/ml/predict/attrition`, {
        method: "POST",
        headers: hrAdminHeaders,
        body: JSON.stringify({}),
      });
      assert.strictEqual(predRes.status, 200);
      const predJson = (await predRes.json()) as {
        status: string;
        predictions: Array<{ employeeName: string }>;
        evaluationMetrics: { cvRocAuc: number };
      };
      assert.strictEqual(predJson.status, "completed");
      assert.ok(predJson.predictions.length > 0);
      assert.ok(typeof predJson.evaluationMetrics.cvRocAuc === "number");

      // Overview now reflects real evaluated metrics
      const overviewAfterRes = await fetch(`${baseUrl}/api/ml/overview`, {
        headers: hrAdminHeaders,
      });
      assert.strictEqual(overviewAfterRes.status, 200);
      const overviewAfter = (await overviewAfterRes.json()) as {
        analyticsMode: string;
        models: { attrition: { evaluationMetrics: { cvRocAuc: number } | null } };
      };
      assert.notStrictEqual(overviewAfter.analyticsMode, "NOT_YET_EVALUATED");
      assert.ok(overviewAfter.models.attrition.evaluationMetrics?.cvRocAuc);
    });
  });

  test("7. Production environment strictly forbids local pglite:// DATABASE_URL", () => {
    const check = validateRuntimeEnvironment(
      {
        NODE_ENV: "production",
        DATABASE_URL: "pglite://./.local/rekker-poc-pgdata",
        PEOPLEOS_AUTH_MODE: "clerk",
        CLERK_SECRET_KEY: "sk_live_dummy_test",
        CLERK_PUBLISHABLE_KEY: "pk_live_dummy_test",
        PEOPLEOS_ENCRYPTION_KEY: "a-very-strong-independent-secret-key-32chars!",
        PEOPLEOS_ALLOWED_ORIGINS: "https://hr.rekker.co.ke",
      },
      { throwOnFatal: false },
    );
    assert.strictEqual(check.valid, false);
    assert.ok(check.errors.some((e) => e.includes("pglite://")));
  });
});
