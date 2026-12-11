#!/usr/bin/env node
// Simulates the Refold QuickBooks -> QXM sync against the mock, using real QBO-shaped
// payloads from fixtures/quickbooks. Use it to rehearse, or as a fallback in the live demo.
//
//   node scripts/qbo-sync.js --scenario initial
//   node scripts/qbo-sync.js --scenario all --delay 1500
//
// Scenarios: initial | rerun | payment-partial | payment-final | update | error | all
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as map from '../src/mappings/quickbooks.js';
import { CREDENTIALS } from '../src/seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(__dirname, '..', 'fixtures', 'quickbooks');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const BASE = (args.base || process.env.QXM_BASE_URL || 'http://localhost:4010').replace(/\/$/, '');
const SCENARIO = args.scenario || 'initial';
const DELAY = Number(args.delay ?? 400);

const c = { dim: (s) => `\x1b[2m${s}\x1b[0m`, green: (s) => `\x1b[32m${s}\x1b[0m`, yellow: (s) => `\x1b[33m${s}\x1b[0m`, red: (s) => `\x1b[31m${s}\x1b[0m`, cyan: (s) => `\x1b[36m${s}\x1b[0m`, bold: (s) => `\x1b[1m${s}\x1b[0m` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const resultColor = { created: c.green, updated: c.cyan, unchanged: c.dim, failed: c.red };

let token = null;
async function auth() {
  const res = await fetch(`${BASE}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'qbo-sync-simulator' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: CREDENTIALS.client_id, client_secret: CREDENTIALS.client_secret }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Auth failed (${res.status}): ${JSON.stringify(body)}`);
  token = body.access_token;
  console.log(c.dim(`✓ authenticated with client_credentials (expires in ${body.expires_in}s)`));
}

async function api(method, p, body) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${BASE}${p}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'qbo-sync-simulator' }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if ((res.status === 503 || res.status === 429) && attempt < 4) {
      const wait = Number(res.headers.get('retry-after') || 0) * 1000 || 500 * 2 ** attempt;
      console.log(c.yellow(`  ↻ ${res.status} from QXM, retrying in ${wait}ms (attempt ${attempt + 1})`));
      await sleep(wait);
      continue;
    }
    return { status: res.status, body: json };
  }
}

async function bulk(objectSlug, records, label) {
  const { status, body } = await api('POST', `/api/v1/${objectSlug}/bulk`, { records });
  if (status >= 400 && status !== 207) { console.log(c.red(`  ✗ ${label}: HTTP ${status} ${JSON.stringify(body)}`)); return body; }
  const s = body.summary;
  const parts = [s.created && c.green(`${s.created} created`), s.updated && c.cyan(`${s.updated} updated`), s.unchanged && c.dim(`${s.unchanged} unchanged`), s.failed && c.red(`${s.failed} failed`)].filter(Boolean);
  console.log(`  ${label.padEnd(18)} ${String(records.length).padStart(3)} records → ${parts.join(', ')}`);
  for (const r of body.results.filter((x) => x.result === 'failed')) console.log(c.red(`     #${r.index} ${r.external_id}: ${r.error.message}`));
  for (const r of body.results.filter((x) => x.warnings)) console.log(c.yellow(`     #${r.index} ${r.external_id}: ${r.warnings.join('; ')}`));
  await sleep(DELAY);
  return body;
}

async function upsert(objectSlug, record, label) {
  const ext = record.external_id;
  const { status, body } = await api('PUT', `/api/v1/${objectSlug}/external/${encodeURIComponent(ext)}`, record);
  if (status >= 400) {
    console.log(c.red(`  ✗ ${label} ${ext} → HTTP ${status} ${body?.error?.code}: ${body?.error?.message}`));
    return null;
  }
  console.log(`  ${resultColor[body.result](`${body.result.toUpperCase().padEnd(9)}`)} ${label} ${ext} → ${body.data.id}`);
  return body.data;
}

async function showTimeline(jobExternalId) {
  const { body } = await api('GET', `/api/v1/jobs/external/${jobExternalId}`);
  const job = body?.data;
  if (!job) return;
  const tl = await api('GET', `/api/v1/jobs/${job.id}/timeline`);
  console.log(c.bold(`\n  ${job.job_name} (${job.id}) — status ${c.cyan(job.status)}, deposit_paid=${job.deposit_paid ? c.green('true') : c.yellow('false')}`));
  for (const e of tl.body.data.slice(-5)) console.log(c.dim(`    ${e.at.slice(0, 19).replace('T', ' ')}  ${e.type.padEnd(14)} ${e.message}`));
}

// ------------------------------------------------------------------ scenarios

async function initial(title = 'Initial load (bulk, in dependency order)') {
  console.log(c.bold(`\n▶ ${title}`));
  const terms = load('terms.json').QueryResponse.Term;
  const tax = load('tax.json');
  const ratesById = Object.fromEntries(tax.TaxRates.map((r) => [r.Id, r]));
  const vendors = load('vendors.json').QueryResponse.Vendor;
  const items = load('items.json').QueryResponse.Item;
  const itemsById = Object.fromEntries(items.map((i) => [i.Id, i]));
  const customers = load('customers.json').QueryResponse.Customer;
  const invoices = load('invoices.json').QueryResponse.Invoice;
  const payments = load('payments.json').QueryResponse.Payment;

  await bulk('payment-terms', terms.map(map.mapTerm), 'Terms');
  await bulk('tax-codes', tax.TaxCodes.map((t) => map.mapTaxCode(t, ratesById)), 'Tax codes');
  await bulk('suppliers', vendors.map(map.mapVendor), 'Vendors');
  await bulk('price-book-items', items.map(map.mapItem).filter(Boolean), 'Items');
  await bulk('customers', customers.map(map.mapCustomer).filter(Boolean), 'Customers');
  // jobs carry the contract value from their deposit invoice's "Contract Value" custom field
  const contractByJob = Object.fromEntries(invoices.map((i) => [i.CustomerRef.value, map.invoiceContractValue(i)]).filter(([, v]) => v));
  await bulk('jobs', customers.map((cu) => map.mapJob(cu)).filter(Boolean).map((j) => ({ ...j, contract_amount: contractByJob[j.external_id.slice(4)] ?? null })), 'Sub-customers→Jobs');
  await bulk('job-invoices', invoices.map((i) => map.mapInvoice(i, itemsById)), 'Invoices');
  await bulk('job-payments', payments.flatMap(map.mapPayment), 'Payments');
  await showTimeline('QBO-59');
}

async function payment(key, title) {
  console.log(c.bold(`\n▶ ${title}`));
  const p = load('live-events.json')[key];
  console.log(c.dim(`  QuickBooks Payment ${p.Id}: $${p.TotalAmt} by ${p.PaymentMethodRef.name}, applied to invoice ${p.Line[0].LinkedTxn[0].TxnId}`));
  for (const jp of map.mapPayment(p)) await upsert('job-payments', jp, 'Payment');
  await showTimeline(`QBO-${p.CustomerRef.value}`);
  await sleep(DELAY);
}

async function update() {
  console.log(c.bold('\n▶ Customer edited in QuickBooks (SyncToken 4 → 5)'));
  const cu = load('live-events.json').customer_update;
  await upsert('customers', map.mapCustomer(cu), 'Customer');
  await sleep(DELAY);
}

async function error() {
  console.log(c.bold('\n▶ Invoice for a job that was never synced (shows a clean 422)'));
  const inv = load('live-events.json').invoice_unknown_job;
  await upsert('job-invoices', map.mapInvoice(inv), 'Invoice');
}

async function main() {
  console.log(c.bold(`QuickBooks → QXM sync simulator  ${c.dim(BASE)}`));
  await auth();
  const run = {
    initial: () => initial(),
    rerun: () => initial('Re-run the same initial load (idempotency check: expect 0 created)'),
    'payment-partial': () => payment('payment_partial', 'Partial deposit payment arrives in QuickBooks ($2,000 of $4,900)'),
    'payment-final': () => payment('payment_final', 'Rest of the deposit arrives ($2,900) → deposit rule fires'),
    update,
    error,
    all: async () => { await initial(); await initial('Re-run (idempotency)'); await payment('payment_partial', 'Partial deposit payment ($2,000 of $4,900)'); await payment('payment_final', 'Remaining deposit ($2,900) → deposit rule fires'); await update(); await error(); },
  }[SCENARIO];
  if (!run) { console.error(`Unknown scenario "${SCENARIO}". Use: initial, rerun, payment-partial, payment-final, update, error, all`); process.exit(1); }
  await run();
  console.log(c.dim(`\nDone. Open ${BASE}/ to see the sandbox console.`));
}

main().catch((e) => { console.error(c.red(e.stack || e.message)); process.exit(1); });
