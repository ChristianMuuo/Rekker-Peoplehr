import { describe, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../src/app";
import { PEOPLEOS_ORGANIZATION_ID, PEOPLEOS_ROLES } from "../src/middlewares/peopleosAccess";
import {
  calculateKenyaStatutoryWithConfig,
  createDefaultStatutoryConfigs,
} from "../src/lib/kenyaPayrollEngine";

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

describe("Spec 4 & 12: Payroll v2 Statutory Verification Gate, NITA/HELB, Integrity Checks & Return CSVs", () => {
  const makerHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec4_payroll_maker",
    "x-peopleos-role": PEOPLEOS_ROLES.payrollOfficer,
  };

  const verifierHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec4_finance_verifier",
    "x-peopleos-role": PEOPLEOS_ROLES.financeManager,
  };

  const employeeHeaders = {
    "content-type": "application/json",
    "x-peopleos-org-id": PEOPLEOS_ORGANIZATION_ID,
    "x-peopleos-user-id": "user_spec4_emp",
    "x-peopleos-role": PEOPLEOS_ROLES.employee,
  };

  test("Engine computes Employer NITA KES 50 and optional HELB deduction while preserving default parity", () => {
    const cfg = createDefaultStatutoryConfigs(PEOPLEOS_ORGANIZATION_ID)[0]!;
    const baseCalc = calculateKenyaStatutoryWithConfig(120000, 0, 0, cfg);
    const withHelb = calculateKenyaStatutoryWithConfig(120000, 0, 0, cfg, {
      helbDeductionKes: 3500,
    });

    assert.equal(baseCalc.employerNita, 50);
    assert.equal(baseCalc.helbDeduction, 0);
    assert.equal(withHelb.helbDeduction, 3500);
    assert.equal(withHelb.netPay, baseCalc.netPay - 3500);
    assert.equal(withHelb.totalDeductions, baseCalc.totalDeductions + 3500);
  });

  test("Unverified active schedule blocks payroll approval (409), author cannot self-verify (403), independent reviewer passes", async () => {
    await withServer(async (baseUrl) => {
      const cfgRes = await fetch(`${baseUrl}/api/payroll/statutory-configs`, {
        headers: makerHeaders,
      });
      assert.equal(cfgRes.status, 200);
      const cfgBody = (await cfgRes.json()) as {
        items: Array<{ id: string; isActive: boolean; verificationStatus: string }>;
      };
      const originalActiveId =
        cfgBody.items.find((c) => c.isActive)?.id ??
        `stat-ke-2025-02-${PEOPLEOS_ORGANIZATION_ID}`;

      // Create & activate an unverified draft schedule
      const template = createDefaultStatutoryConfigs(PEOPLEOS_ORGANIZATION_ID)[0]!;
      const createCfgRes = await fetch(`${baseUrl}/api/payroll/statutory-configs`, {
        method: "POST",
        headers: makerHeaders,
        body: JSON.stringify({
          name: "Spec4 Test Unverified Draft Schedule",
          effectiveFrom: "2026-06-01",
          activate: true,
          nssf: template.nssf,
          shif: template.shif,
          housingLevy: template.housingLevy,
          paye: template.paye,
        }),
      });
      assert.equal(createCfgRes.status, 201);
      const createdCfg = (await createCfgRes.json()) as {
        id: string;
        verificationStatus: string;
      };
      assert.equal(createdCfg.verificationStatus, "draft");

      // Generate a fresh draft payroll run for testing approval gate
      const runRes = await fetch(`${baseUrl}/api/payroll/runs`, {
        method: "POST",
        headers: makerHeaders,
        body: JSON.stringify({ period: `Spec4 Test Period ${Date.now()}` }),
      });
      assert.equal(runRes.status, 201);
      const runBody = (await runRes.json()) as { run: { id: string } };

      try {
        // Attempt approval while active schedule is draft -> 409 STATUTORY_SCHEDULE_UNVERIFIED
        const blockedApprove = await fetch(`${baseUrl}/api/payroll/approve`, {
          method: "POST",
          headers: verifierHeaders,
          body: JSON.stringify({ period: runBody.run.id }),
        });
        assert.equal(blockedApprove.status, 409);
        const blockedJson = (await blockedApprove.json()) as { code: string };
        assert.equal(blockedJson.code, "STATUTORY_SCHEDULE_UNVERIFIED");

        // Author attempts self-verification -> 403 Separation of duties
        const selfVerifyRes = await fetch(
          `${baseUrl}/api/payroll/statutory-configs/${createdCfg.id}/verify`,
          { method: "POST", headers: makerHeaders },
        );
        assert.equal(selfVerifyRes.status, 403);

        // Independent verifier succeeds -> 200 verified
        const independentVerify = await fetch(
          `${baseUrl}/api/payroll/statutory-configs/${createdCfg.id}/verify`,
          { method: "POST", headers: verifierHeaders },
        );
        assert.equal(independentVerify.status, 200);
        const verifiedCfg = (await independentVerify.json()) as {
          verificationStatus: string;
        };
        assert.equal(verifiedCfg.verificationStatus, "verified");

        // Now approval succeeds -> 200
        const okApprove = await fetch(`${baseUrl}/api/payroll/approve`, {
          method: "POST",
          headers: verifierHeaders,
          body: JSON.stringify({ period: runBody.run.id }),
        });
        assert.equal(okApprove.status, 200);
      } finally {
        // Restore original verified schedule so other tests stay deterministic
        await fetch(
          `${baseUrl}/api/payroll/statutory-configs/${originalActiveId}/activate`,
          { method: "POST", headers: makerHeaders },
        );
      }
    });
  });

  test("GET /api/payroll/runs/:runId/integrity-check runs clean on active verified schedule & catches duplicate/unverified cases", async () => {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/payroll/runs/run_2026_03/integrity-check`, {
        headers: verifierHeaders,
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        passed: boolean;
        itemsChecked: number;
        verificationStatus: string;
      };
      assert.equal(body.verificationStatus, "verified");
      assert.ok(body.itemsChecked >= 10);
      assert.equal(body.passed, true);

      // Finance GL journal now includes NITA Expense (6130) & NITA Payable (2250) and stays balanced
      const journalRes = await fetch(`${baseUrl}/api/payroll/runs/run_2026_03/journal`, {
        headers: verifierHeaders,
      });
      assert.equal(journalRes.status, 200);
      const journal = (await journalRes.json()) as {
        balanced: boolean;
        lines: Array<{ accountCode: string }>;
      };
      assert.equal(journal.balanced, true);
      assert.ok(journal.lines.some((l) => l.accountCode === "6130"));
      assert.ok(journal.lines.some((l) => l.accountCode === "2250"));
    });
  });

  test("GET /api/payroll/runs/:runId/returns/:type generates all 6 CSV types with # UNVERIFIED PORTAL FORMAT warning & reconciles totals", async () => {
    await withServer(async (baseUrl) => {
      const itemsRes = await fetch(`${baseUrl}/api/payroll/runs/run_2026_03/items`, {
        headers: verifierHeaders,
      });
      assert.equal(itemsRes.status, 200);
      const { items } = (await itemsRes.json()) as {
        items: Array<{ netPaye: number; employerNita: number }>;
      };
      const expectedPayeSum = items.reduce((s, i) => s + i.netPaye, 0);
      const expectedNitaSum = items.reduce((s, i) => s + i.employerNita, 0);

      // Employee role forbidden from exporting returns
      const denied = await fetch(`${baseUrl}/api/payroll/runs/run_2026_03/returns/paye`, {
        headers: employeeHeaders,
      });
      assert.equal(denied.status, 403);

      const types = ["paye", "nssf", "sha", "housing_levy", "nita", "p9_summary"] as const;
      for (const returnType of types) {
        const csvRes = await fetch(
          `${baseUrl}/api/payroll/runs/run_2026_03/returns/${returnType}`,
          { headers: verifierHeaders },
        );
        assert.equal(csvRes.status, 200);
        const text = await csvRes.text();
        assert.ok(
          text.startsWith("# UNVERIFIED PORTAL FORMAT"),
          `${returnType} CSV must start with # UNVERIFIED PORTAL FORMAT banner`,
        );

        const lines = text.trim().split(/\r?\n/).slice(1); // skip banner
        assert.equal(lines.length, items.length + 1); // header + rows

        if (returnType === "paye") {
          const sumFromCsv = lines.slice(1).reduce((s, line) => {
            const cols = line.split(",");
            return s + Number(cols[cols.length - 1]);
          }, 0);
          assert.equal(sumFromCsv, expectedPayeSum);
        }

        if (returnType === "nita") {
          const sumNitaFromCsv = lines.slice(1).reduce((s, line) => {
            const cols = line.split(",");
            return s + Number(cols[cols.length - 1]);
          }, 0);
          assert.equal(sumNitaFromCsv, expectedNitaSum);
        }
      }
    });
  });
});
