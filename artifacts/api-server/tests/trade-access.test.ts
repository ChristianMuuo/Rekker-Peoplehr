import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../src/app";

test("Rekker Trade access control and money validation", async (t) => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/trade`;
  const call = (path: string, role: string, body?: unknown) =>
    fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", "x-peopleos-role": role },
      body: body ? JSON.stringify(body) : undefined,
    });

  try {
    await t.test("employees cannot read trade finance data", async () => {
      for (const path of ["/overview", "/reconciliations", "/businesses/biz-001/statement", "/crm/sales-reps"]) {
        assert.equal((await call(path, "employee")).status, 403, path);
      }
    });

    await t.test("signed-out callers are rejected", async () => {
      const res = await fetch(`${base}/reconciliations`, { headers: { "x-peopleos-auth": "signed-out" } });
      assert.equal(res.status, 401);
    });

    await t.test("sales cannot approve credit or record payments", async () => {
      assert.equal((await call("/businesses/biz-001/verify", "sales_manager", { approved: true })).status, 403);
      assert.equal((await call("/reconciliations", "sales_manager", { invoiceId: "inv-001" })).status, 403);
    });

    await t.test("negative payments and quantities are rejected", async () => {
      const pay = await call("/reconciliations", "finance_manager", {
        invoiceId: "inv-001",
        referenceNumber: "NEG-1",
        amountCents: -100,
      });
      assert.equal(pay.status, 400);
      const order = await call("/orders", "sales_manager", {
        businessId: "biz-001",
        items: [{ productId: "prod-001", quantityCartons: -5 }],
      });
      assert.equal(order.status, 400);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
