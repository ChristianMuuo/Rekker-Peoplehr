import http from "node:http";
import crypto from "node:crypto";

const PORT = Number(process.env.POC_BRIDGE_PORT || 8002);
const API_BASE = (process.env.PEOPLEOS_API_URL || "http://127.0.0.1:5000").replace(/\/$/, "");
const WEB_BASE = (process.env.PEOPLEOS_WEB_URL || "http://127.0.0.1:5173").replace(/\/$/, "");
const ADMIN_EMAIL = process.env.POC_ADMIN_EMAIL || "demo.hradmin@rekker-demo.invalid";
const ADMIN_PASSWORD = process.env.POC_ADMIN_PASSWORD || "RekkerDemo!2026";

const capturedEmails = [];
const simEvents = [];

function extractActionLinks(text) {
  const regex = /(https?:\/\/[^\s"'<>]+|\/(?:accept-invite|reset-password)\?token=[^\s"'<>]+)/g;
  return Array.from(new Set(String(text || "").match(regex) || []));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

async function authenticateWithPeopleOs() {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      organizationId: "rekker-demo",
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Auth failed with HTTP ${res.status}`);
  }
  const setCookieHeader =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie")].filter(Boolean);
  const cookieHeader = setCookieHeader
    .map((c) => String(c).split(";")[0])
    .filter(Boolean)
    .join("; ");
  return {
    cookieHeader,
    csrfToken: body.csrfToken || "",
  };
}

async function callPeopleOs(method, path, payload) {
  const auth = await authenticateWithPeopleOs();
  const headers = {
    "content-type": "application/json",
    cookie: auth.cookieHeader,
    "x-csrf-token": auth.csrfToken,
  };
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body };
}

function renderHtmlConsole() {
  const emailCards = capturedEmails
    .map((m) => {
      const linksHtml = (m.links || [])
        .map(
          (url) =>
            `<a href="${url}" target="_blank" rel="noreferrer" style="display:inline-block;margin-top:8px;margin-right:8px;padding:7px 12px;border-radius:8px;background:#C71D1D;color:#fff;text-decoration:none;font-weight:700;font-size:12px;">Open Action Link &rarr;</a>`,
        )
        .join("");
      return `<div style="border:1px solid #e7e5e4;border-radius:12px;padding:14px;background:#fff;margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
          <strong style="font-size:13px;color:#1c1917;">${m.subject}</strong>
          <span style="font-size:11px;padding:2px 8px;border-radius:999px;background:#f5f5f4;color:#57534e;text-transform:uppercase;">${m.category}</span>
        </div>
        <div style="font-size:12px;color:#78716c;margin-top:4px;">To: ${m.to} &middot; ${m.receivedAt}</div>
        <pre style="white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:11px;background:#fafaf9;border:1px solid #f5f5f4;padding:10px;border-radius:8px;margin:8px 0 0;">${m.text}</pre>
        <div>${linksHtml}</div>
      </div>`;
    })
    .join("");

  const simLogRows = simEvents
    .map(
      (ev) => `<div style="padding:10px;border-bottom:1px solid #f5f5f4;font-size:12px;">
        <strong style="color:${ev.ok ? "#166534" : "#991b1b"}">[HTTP ${ev.status}] ${ev.type}</strong>
        <span style="color:#78716c;margin-left:8px;">${ev.at}</span>
        <pre style="white-space:pre-wrap;font-size:11px;margin:4px 0 0;color:#44403c;">${JSON.stringify(ev.response, null, 2)}</pre>
      </div>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Rekker PeopleOS — PoC Companion & Simulator Bridge</title>
  <meta name="viewport" content="width=device-width,initial-scale=1" />
</head>
<body style="margin:0;background:#f6f3ef;font-family:system-ui,-apple-system,sans-serif;color:#1c1917;">
  <div style="max-width:1100px;margin:0 auto;padding:28px 20px;">
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:20px;">
      <div>
        <div style="font-size:11px;font-weight:800;letter-spacing:.14em;color:#C71D1D;text-transform:uppercase;">PoC Non-Production Simulator Console</div>
        <h1 style="margin:4px 0 0;font-size:24px;">Rekker PeopleOS Live Integration Bridge</h1>
        <p style="margin:4px 0 0;font-size:13px;color:#57534e;">Captures real EMAIL_WEBHOOK_URL invites/resets, simulates plant biometric clock punches, and pushes sample POS orders (no payment/M-Pesa triggers).</p>
      </div>
      <div style="display:flex;gap:8px;">
        <a href="${WEB_BASE}/overview" target="_blank" style="padding:9px 14px;border-radius:10px;background:#1c1917;color:#fff;text-decoration:none;font-size:12px;font-weight:700;">Open PeopleOS Web &nearr;</a>
        <button onclick="location.reload()" style="padding:9px 14px;border-radius:10px;border:1px solid #d6d3d1;background:#fff;cursor:pointer;font-size:12px;font-weight:600;">Refresh</button>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px;margin-bottom:20px;">
      <section style="background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:18px;">
        <h2 style="margin:0 0 6px;font-size:16px;">1. Biometric Gate Kiosk Simulator</h2>
        <p style="margin:0 0 12px;font-size:12px;color:#78716c;">Dispatches real <code>/api/attendance/clock-in</code> and <code>/clock-out</code> punches (tests 409 duplicate clock-in guard live).</p>
        <label style="display:block;font-size:11px;font-weight:700;color:#57534e;margin-bottom:4px;">Employee</label>
        <select id="bioEmp" style="width:100%;padding:8px;border:1px solid #d6d3d1;border-radius:8px;margin-bottom:10px;font-size:12px;">
          <option value="10000000-0000-4000-8000-000000000002">REK-002 · Mwangi Kariuki (Filling Line Technician)</option>
          <option value="10000000-0000-4000-8000-000000000004">REK-004 · Wanjiku Kimani (Route Dispatch)</option>
          <option value="10000000-0000-4000-8000-000000000008">REK-008 · Kevin Wekesa (Commercial Driver)</option>
        </select>
        <div style="display:flex;gap:8px;">
          <button onclick="runBiometric('clock-in')" style="flex:1;padding:9px 12px;border:none;border-radius:9px;background:#C71D1D;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Scan Badge: Clock In</button>
          <button onclick="runBiometric('clock-out')" style="flex:1;padding:9px 12px;border:1px solid #d6d3d1;border-radius:9px;background:#fff;color:#1c1917;font-weight:700;font-size:12px;cursor:pointer;">Scan Badge: Clock Out</button>
        </div>
      </section>

      <section style="background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:18px;">
        <h2 style="margin:0 0 6px;font-size:16px;">2. POS / Storefront Order Bridge</h2>
        <p style="margin:0 0 12px;font-size:12px;color:#78716c;">Pushes a live distributor order into <code>/api/trade/orders</code> to verify stock allocation &amp; invoice sync without payment execution.</p>
        <label style="display:block;font-size:11px;font-weight:700;color:#57534e;margin-bottom:4px;">POS Terminal Reference</label>
        <input id="posRef" value="POS-NAI-TERMINAL-04" style="width:100%;box-sizing:border-box;padding:8px;border:1px solid #d6d3d1;border-radius:8px;margin-bottom:10px;font-size:12px;" />
        <button onclick="runPosOrder()" style="width:100%;padding:9px 12px;border:none;border-radius:9px;background:#1c1917;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Sync POS Order to Rekker Trade</button>
      </section>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:16px;">
      <section style="background:#fafaf9;border:1px solid #e7e5e4;border-radius:16px;padding:18px;">
        <h2 style="margin:0 0 10px;font-size:16px;">Captured Transactional Emails (${capturedEmails.length})</h2>
        ${emailCards || '<p style="font-size:12px;color:#78716c;">No emails captured yet. Trigger an Invite User, Hire Candidate, or Forgot Password flow inside PeopleOS.</p>'}
      </section>
      <section style="background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:18px;">
        <h2 style="margin:0 0 10px;font-size:16px;">Live Bridge Activity Log (${simEvents.length})</h2>
        <div style="max-height:420px;overflow:auto;">
          ${simLogRows || '<p style="font-size:12px;color:#78716c;">Trigger a Biometric Scan or POS Order above to see live API responses.</p>'}
        </div>
      </section>
    </div>
  </div>
  <script>
    async function runBiometric(action) {
      const employeeId = document.getElementById('bioEmp').value;
      await fetch('/api/sim/attendance', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ employeeId, action })
      });
      location.reload();
    }
    async function runPosOrder() {
      const poReference = document.getElementById('posRef').value;
      await fetch('/api/sim/pos-order', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ poReference })
      });
      location.reload();
    }
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
    if (req.method === "GET" && url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok", emailsCaptured: capturedEmails.length }));
      return;
    }

    if (req.method === "POST" && url.pathname === "/webhook/email") {
      const payload = await readJsonBody(req);
      const record = {
        id: crypto.randomUUID(),
        to: payload.to || "unknown",
        subject: payload.subject || "(no subject)",
        text: payload.text || "",
        category: payload.category || "transactional",
        links: extractActionLinks(payload.text || ""),
        receivedAt: new Date().toISOString(),
      };
      capturedEmails.unshift(record);
      if (capturedEmails.length > 50) capturedEmails.length = 50;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ accepted: true, id: record.id }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/emails") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ items: capturedEmails }));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/sim/attendance") {
      const payload = await readJsonBody(req);
      const action = payload.action === "clock-out" ? "clock-out" : "clock-in";
      const result = await callPeopleOs("POST", `/api/attendance/${action}`, {
        employeeId: payload.employeeId || "10000000-0000-4000-8000-000000000002",
        shiftName: "Plant Biometric Gate A (Day Shift)",
      });
      simEvents.unshift({
        type: `BIOMETRIC_${action.toUpperCase()}`,
        at: new Date().toISOString(),
        status: result.status,
        ok: result.ok,
        response: result.body,
      });
      if (simEvents.length > 30) simEvents.length = 30;
      res.writeHead(result.status, { "content-type": "application/json" });
      res.end(JSON.stringify(result.body));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/sim/pos-order") {
      const payload = await readJsonBody(req);
      const result = await callPeopleOs("POST", "/api/trade/orders", {
        businessId: "biz-001",
        poReference: `${payload.poReference || "POS-SYNC"}-${Date.now().toString().slice(-4)}`,
        deliveryNotes: "Synced from POS / shop.rekker.co.ke PoC bridge",
        items: [
          { productId: "prod-001", quantityCartons: 2 },
          { productId: "prod-003", quantityCartons: 1 },
        ],
      });
      simEvents.unshift({
        type: "POS_TRADE_ORDER_SYNC",
        at: new Date().toISOString(),
        status: result.status,
        ok: result.ok,
        response: result.body,
      });
      if (simEvents.length > 30) simEvents.length = 30;
      res.writeHead(result.status, { "content-type": "application/json" });
      res.end(JSON.stringify(result.body));
      return;
    }

    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(renderHtmlConsole());
  } catch (err) {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Rekker PoC Bridge listening at http://127.0.0.1:${PORT}`);
});
