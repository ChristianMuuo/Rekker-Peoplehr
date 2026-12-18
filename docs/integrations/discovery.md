# Rekker PeopleOS — External Integrations & Discovery Architecture

## 1. Boundary with `rekker.co.ke` & `shop.rekker.co.ke`

In accordance with **Standing Rule 1 (Preserve)**, Rekker PeopleOS is strictly an enterprise HRMS and Workforce ERP. It **never** duplicates customer e-commerce catalogues, carts, checkouts, or public order tracking hosted on `rekker.co.ke` or `shop.rekker.co.ke`.

### Publicly Observable Discovery Summary
- **Corporate & Brand Portfolio (`rekker.co.ke`)**: Showcases Rekker Limited's Kenyan manufacturing and FMCG brand portfolio — **Saffron Milan** (Personal Care & Beauty), **Bio Saff** (Botanical Home & Body Care), **Cornells** (Mass Beauty & Fragrances), and **PetCare** (Veterinary & Pet Hygiene). PeopleOS models these 4 brands in `brandAndOshService.ts` strictly for **internal workforce labour cost allocation**.
- **Online Storefront (`shop.rekker.co.ke`)**: Customer storefront supporting M-Pesa checkout flows. PeopleOS never connects directly to the storefront database; any future commercial incentive or commission actuals sync will consume signed read-only webhooks or API feeds using an isolated service credential.

---

## 2. Integration Status Registry

| Integration | Direction | Transport / Protocol | Environment Variables | Current Status |
|---|---|---|---|---|
| **Safaricom Daraja M-Pesa B2C** | Outbound / Callback | REST + OAuth2 + Signed Callback | `MPESA_ENV`, `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_INITIATOR_NAME`, `MPESA_SECURITY_CREDENTIAL`, `MPESA_TIMEOUT_URL`, `MPESA_RESULT_URL` | **Awaiting credentials** (`SANDBOX_SIMULATION` when unset; requires Maker-Checker payroll approval before triggering) |
| **Clerk Identity & MFA** | Inbound / Webhook | JWT Bearer + Svix Webhook | `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY` | **Awaiting credentials** in demo mode; enforced in `NODE_ENV=production` |
| **PostgreSQL Database** | Bidirectional | TCP / TLS (`pg` + Drizzle ORM) | `DATABASE_URL` | **Awaiting credentials** in local sandbox; required in production |
| **Python ML Sidecar Engine** | Outbound | HTTP JSON (`/predict/*`) | `PEOPLEOS_ML_URL`, `PEOPLEOS_PYTHON_BIN` | **Optional / Degraded-safe** (gated behind minimum row sufficiency thresholds) |
| **OpenAI Narrative Synthesis** | Outbound (PII-stripped) | HTTPS REST | `OPENAI_API_KEY`, `OPENAI_MODEL` | **Optional** (`tool-grounded-synthesizer-v2` deterministic fallback active; never receives national IDs, bank accounts, or case notes) |
| **Factory Biometric Devices** | Inbound | HTTPS Webhook (Bearer/HMAC) | `BIOMETRIC_SYNC_SECRET` | **Awaiting credentials** (env contract defined; requires shop-floor hardware pairing) |
| **KRA eTIMS Advisory Sync** | Outbound | HTTPS REST | `KRA_ETIMS_API_KEY`, `KRA_ETIMS_DEVICE_SERIAL` | **Awaiting credentials** |
| **SMS / WhatsApp Frontline Gateway** | Outbound | HTTPS REST (e.g., Africa's Talking) | Not yet provisioned | **Not connected** (strict policy: no salary, ID, or HR case details transmitted over SMS/WhatsApp) |

---

## 3. Statutory Portal Exports (File-Based — No Portal API)

KRA iTax, NSSF, SHA/SHIF, Housing Levy, and NITA do not expose open direct employer filing APIs in this environment. PeopleOS generates RFC-4180 CSV download files (`GET /api/payroll/runs/:runId/returns/:type`) with formula-injection protection (`=`, `+`, `-`, `@` prefix escaping in `rfc4180Csv.ts`):

- Supported return types: `paye`, `nssf`, `sha`, `housing_levy`, `nita`, `p9_summary`.
- **Important Compliance Notice**: Every downloaded return CSV begins with the banner:
  `# UNVERIFIED PORTAL FORMAT - VERIFY HEADERS AGAINST KRA iTax / NSSF / SHA / NITA BEFORE PORTAL UPLOAD`
  Finance officers must reconcile exact column order and employer PINs against current portal templates before submission.
