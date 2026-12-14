# QXM Pro mock sandbox

A stand-in for a QXM Pro sandbox, built to demo a **QuickBooks Online → QXM** sync through Refold.
It has three parts:

- **Mock QXM API.** OAuth2, REST endpoints, upserts keyed on QuickBooks ids, bulk load, job timelines and webhooks.
- **Sandbox console.** A web UI you show in the demo. Records, the jobs board and the API log update live as the sync runs.
- **QuickBooks simulator.** Real QBO v3 payloads plus the reference mapping, so you can rehearse without Refold.

This is not the real QXM API. The field names are deliberately different from QuickBooks' names, so the mapping step has real work to show.

## Run it

```bash
cd qxm-mock
npm start                      # http://localhost:4010  (Node 18+, no npm install needed)
npm run sync                   # optional: play the full QuickBooks story against it
```

Data is kept in `data/db.json` and survives restarts. `npm run dev` restarts the server when a file changes.

## Credentials (sandbox only)

| | |
|---|---|
| Base URL | `http://localhost:4010` (or your tunnel URL) |
| Token URL | `POST /oauth/token` |
| client_credentials | `client_id=qxm_sandbox_refold`, `client_secret=qxm_sk_test_5f3c9a7e21d84b6c` (body or HTTP Basic) |
| password grant (like the real QXM API) | `username=demo@cavecreekstone.test`, `password=Sandbox#2026` |
| API key alternative | header `X-API-Key: qxm_test_key_7d1e4b9a` |
| Identity endpoint | `GET /api/v1/me` → `tenant.id` |

Tokens last 3600 s. The password grant also returns a refresh token.

## API

```
POST   /oauth/token                          client_credentials | password | refresh_token

GET|POST         /api/v1/{object}
GET|PATCH|DELETE /api/v1/{object}/{id}
GET|PUT          /api/v1/{object}/external/{qbo_id}    upsert (idempotent)
POST             /api/v1/{object}/bulk                 initial load, up to 500, upsert on external_id

{object} = customers | jobs | price-book-items | suppliers | job-invoices | job-payments | payment-terms | tax-codes
         | inventory-types | inventory-items | purchase-orders | contracts

GET    /api/v1/jobs/{id}/timeline            status history
POST   /api/v1/contracts/{id}/sign                       fires contract.signed
GET    /api/v1/contracts/{id}/milestones[/{milestone_id}]
PATCH  /api/v1/contracts/{id}/milestones/{milestone_id}   e.g. write back the QBO invoice as erp_ref
POST   /api/v1/contracts/{id}/milestones/{milestone_id}/complete   fires milestone.completed
POST   /api/v1/purchase-orders/{id}/receive  receive stock ({"lines":[{"line_no":1,"qty":4}]}, or no body for everything outstanding)
GET    /api/v1/me
GET|POST /api/v1/webhooks, DELETE /api/v1/webhooks/{id}
GET    /openapi.json, /openapi.yaml          full OpenAPI 3 spec (add ?download=1 to save it as a file; also on the console Developer page)
GET    /webhooks.md                          webhook guide: events, payloads, signing (?download=1 to save; also on the Developer page)
```

- **List endpoints** accept `?updated_since=&page=&limit=` (max 200), plus `q`, `external_id`, `status`, `customer_id`, `job_id`, `source` and `sort` (default `-updated_at`). The response is `{ data, page, limit, total, has_more, next_page }`.
- **Every object** carries `external_id` (`QBO-58`), `external_sync_token` and `source` (`quickbooks` or `qxm`).
- **Upsert by external id.** `PUT …/external/58` and `PUT …/external/QBO-58` are equivalent. The result is `created` (201), `updated` or `unchanged` (200), and the `X-Upsert-Result` header says the same. Re-running a sync never creates duplicates, and a plain `POST` that reuses an `external_id` gets a `409`.
- **References by QBO id.** Instead of a QXM id you can send `customer_external_id`, `job_external_id`, `job_invoice_external_id`, `payment_term_external_id`, `tax_code_external_id`, `preferred_supplier_external_id`, or `lines[].price_book_item_external_id`. A reference that doesn't resolve returns `422 reference_not_found`, which names the record to sync first.
- **Computed fields.** Invoice `subtotal`, `amount_paid`, `balance_due` and `status` (`open`, `partial` or `paid`) come from the lines and payments. `total` and `tax_total` can be sent from QBO and are kept as authoritative.
- **Errors** look like `{ "error": { "code", "message", "details" } }`. OAuth errors use the standard `{ error, error_description }`.

### Business rules on the mock side

1. **Deposit invoice issued.** When a deposit invoice (`invoice_type: "deposit"`) is created for a job that is `quoted`, the job moves to `awaiting_deposit`.
2. **Deposit rule.** After every job payment on a deposit invoice, the mock compares payments with the requirement:
   - The requirement is `deposit_required_pct` × `contract_amount`.
   - If the job has no `contract_amount`, the requirement is the full deposit invoice total.

   When payments reach the requirement, the mock:
   - sets `deposit_paid = true`
   - moves the job from `quoted` or `awaiting_deposit` to `ready_to_template`
   - adds `payment`, `deposit_met` and `status_change` entries to the timeline
   - fires the `job.deposit_paid` and `job.status_changed` webhooks
3. **Deleting a payment** can undo the deposit (a `deposit_reversed` timeline entry). Deleting records that others still reference returns `409`.
4. **Receiving a purchase order** (`POST …/receive`, or sending `"status": "received"`) adds the quantities to each inventory item's `on_hand`, sets the PO to `partially_received` or `received`, logs a receipt, fires `purchase_order.received`, and, for a PO tied to a job, adds a `material_received` timeline entry. Inventory items carry `available` (`on_hand − committed`) and `on_order` (still to arrive on sent POs), both computed. `GET /api/v1/inventory-items?low_stock=true` lists items at or below `reorder_point`.
5. **Contracts and milestones (QXM → QuickBooks).** A contract has lines and a `milestones` schedule; each milestone is a `pct` of the total or a fixed `amount` and moves `pending → completed → invoiced`. Signing (`POST …/sign` or `status: "signed"`) fires `contract.signed` and adds a timeline entry on the job. Completing a milestone needs a signed contract and fires `milestone.completed` with `amount_to_invoice`. When every milestone is done the contract becomes `complete`.
6. **Writing QuickBooks ids back.** Contracts, milestones and purchase orders carry `erp_ref` (`{ system, type, id, doc_number, url, synced_at }`), null until Refold writes it. Writing `erp_ref` onto a completed milestone marks it `invoiced`. `?erp_ref_missing=true` lists what still has to be pushed, and `GET /api/v1/contracts?milestone_status=completed` lists contracts with milestones ready to invoice. This is separate from `external_id`, which marks records that came *from* QuickBooks.

Webhook events for the QXM → QuickBooks workflows: `contract.signed`, `milestone.completed`, `purchase_order.created`, `purchase_order.received` (every object also sends `<object>.created` / `<object>.updated`).

## QuickBooks → QXM mapping

The reference implementation is `src/mappings/quickbooks.js`, which you can use as the spec for the Refold workflow.

| QBO object | QXM object | Notes |
|---|---|---|
| Term | payment_term | `DueDays → due_days`, `DiscountPercent → discount_pct` |
| TaxCode + TaxRate | tax_code | `rate_pct` = sum of the group's `RateValue`s |
| Vendor | supplier | `AcctNum → account_number`, `TermRef → payment_term_external_id` |
| Item | price_book_item | `category` from the SKU prefix (MAT, FAB, EDG, CUT, INS, ACC); `unit` from "(per sqft)" in Description; `PurchaseCost → cost`; deposit items skipped |
| Customer (`Job=false`) | customer | `customer_type` inferred from the company name |
| Customer (`Job=true`, sub-customer) | job | `ParentRef → customer_external_id`; `ShipAddr → site_address`; status is never sent (QXM owns it) |
| Invoice | job_invoice | `CustomerRef` (the sub-customer) → `job_external_id`; custom field "Invoice Type" → `invoice_type`; custom field "Contract Value" → the job's `contract_amount` |
| Item category (`Type=Category`) | inventory_type | not in the sync script yet |
| Item (`Type=Inventory`) | inventory_item | `QtyOnHand → on_hand`, `PurchaseCost → unit_cost`, `ParentRef → inventory_type_external_id`; not in the sync script yet |
| PurchaseOrder | purchase_order | `VendorRef → supplier_external_id`, `Line.ItemBasedExpenseLineDetail.ItemRef → lines[].inventory_item_external_id`, `POStatus` Open/Closed; not in the sync script yet |
| Payment | job_payment | one per `Line.LinkedTxn` invoice; `PaymentMethodRef.name` → `method`; `PaymentRefNum` → `reference` |

Sync order: terms → tax codes → vendors → items → customers → jobs → invoices → payments. Each object depends on the ones before it.

## Demo script

```bash
npm run reset                                            # clean baseline (also: Developer page → Reset)
node scripts/qbo-sync.js --scenario initial              # 1. initial load: watch the console fill up
node scripts/qbo-sync.js --scenario rerun                # 2. idempotency: everything "unchanged"
node scripts/qbo-sync.js --scenario payment-partial      # 3. $2,000 of $4,900 deposit: job stays Awaiting deposit
node scripts/qbo-sync.js --scenario payment-final        # 4. $2,900 more: job jumps to Ready to template
node scripts/qbo-sync.js --scenario update               # 5. customer edited in QBO: "updated", SyncToken 5
node scripts/qbo-sync.js --scenario error                # 6. invoice for an unsynced job: clean 422
```

Keep the console on **Jobs board** for steps 3 and 4 so the audience sees the Smith Residence card move. Open the card to show its timeline.

With Refold doing the sync, point the workflow at the mock and skip the simulator, or use it for whichever steps aren't built yet. Add `--base https://your-tunnel-url` to run the simulator against a tunnel, and `--delay 1500` to slow it down for an audience.

### Reset between rehearsals

- `POST /mock/reset` (or `POST /reset`): back to the baseline seed: a few months of QXM-native history (10 customers, 12 jobs across every stage, 12 invoices, 13 payments, 5 suppliers, 17 price book items, 8 contracts with milestone schedules, 6 inventory types with 22 items, 7 purchase orders) and nothing from QuickBooks.
- `POST /mock/reset {"mode":"empty"}`: wipes all data.
- Credentials and the Refold connection survive both.

### Failure simulation (Developer page or `PATCH /mock/settings`)

`latency_ms`, `error_rate` (0–1, random 503s), `rate_limit_per_minute` (429 with `Retry-After`), `force_auth_failure` (every login fails with QXM's real "username/password couple is invalid" error) and `token_ttl_seconds`. These only affect API clients, never the console.

### Control-plane endpoints (not part of the QXM API)

`GET /mock/info`, `GET|DELETE /mock/logs`, `GET /mock/events` (server-sent events), `GET|PATCH /mock/settings`, `POST /mock/reset`

## Hosting on Vercel (stable base URL)

Live copy: https://refold-qxm-mock.vercel.app. The Vercel project is connected to this GitHub repo: a push to `main` deploys to production, and a push to any other branch gets a preview URL. Steps 1–4 below are only needed to set up a fresh copy.

Refold runs in the cloud, so `localhost` is not reachable. Deploying to Vercel gives a fixed `https://<project>.vercel.app` base URL.

Serverless functions keep no memory or disk between requests, so the hosted copy stores its state in **Upstash Redis**. It uses the REST API, with no SDK. Writes are serialised with a Redis lock, so parallel sync calls cannot overwrite each other. The console polls `/mock/events` every 1.5 s instead of keeping a live stream open.

1. `npx vercel login`, then `npx vercel link` in this folder. Create the project, for example `refold-qxm-mock`.
2. In the Vercel dashboard, open the project, then **Storage**, then **Upstash for Redis** (free tier), and connect it. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Set these env vars for Production:
   - `MOCK_ADMIN_TOKEN`: a long random string. It unlocks reset, failure simulation and edits in the console (credentials are always shown). Without it, admin actions are disabled on the hosted copy.
   - Optional: `QXM_CLIENT_ID`, `QXM_CLIENT_SECRET`, `QXM_USERNAME`, `QXM_PASSWORD`, `QXM_API_KEY`. These replace the sandbox credentials. After changing them, reset the sandbox.
4. `npx vercel --prod`.
5. Run the sync against it: `node scripts/qbo-sync.js --base https://<project>.vercel.app --scenario all`.

On the hosted copy:

- The QXM API (`/oauth/token`, `/api/v1/*`) works with the sandbox credentials as usual.
- Console data views are open to anyone with the URL. The data is fictional.
- Credentials are shown on the Developer page to anyone. The deployment's own console can edit, reset and change settings without a token (it sends `X-QXM-Console: 1` from its own origin). Anything else calling `/mock/*` needs the admin token in the `X-Mock-Admin-Token` header, for example: `curl -X POST https://<project>.vercel.app/mock/reset -H "X-Mock-Admin-Token: …"`.

Locally (`npm start`), nothing changes: data lives in `data/db.json` and localhost is always admin. Set `KV_REST_API_URL` and `KV_REST_API_TOKEN` locally to run against the hosted Redis.

## Files

```
src/app.js                 router, auth, generic CRUD/upsert, business rules (handle(req,res))
src/server.js              local entry point (npm start)
api/handler.js, vercel.json Vercel entry point and rewrites
src/store.js, src/seed.js  storage (file locally, Upstash Redis hosted) and baseline seed
src/openapi.js             OpenAPI 3 spec
src/mappings/quickbooks.js QBO → QXM reference mapping
scripts/qbo-sync.js        QuickBooks sync simulator (scenarios above)
fixtures/quickbooks/       QBO v3-shaped sample payloads
public/                    sandbox console (index.html, console.js, styles.css)
```
