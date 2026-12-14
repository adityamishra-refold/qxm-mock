// QXM Pro mock sandbox: OAuth2 + REST API + console backend.
// Zero dependencies. Node 18+. Exported as handle(req, res): used by src/server.js (local)
// and api/handler.js (Vercel).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';
import { CREDENTIALS, buildSeed } from './seed.js';
import { buildOpenApi, toYaml } from './openapi.js';
import { buildWebhookDocs } from './webhook-docs.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = Number(process.env.PORT || 4010);
const ADMIN_TOKEN = process.env.MOCK_ADMIN_TOKEN || '';

const db = store.db;

// ---------------------------------------------------------------- object model

export const OBJECTS = {
  'customers':        { coll: 'customers',        singular: 'customer',        prefix: 'cus', search: ['display_name', 'company_name', 'contact.email'], required: ['display_name'] },
  'jobs':             { coll: 'jobs',             singular: 'job',             prefix: 'job', search: ['job_name'], required: ['job_name', 'customer_id'] },
  'price-book-items': { coll: 'price_book_items', singular: 'price_book_item', prefix: 'pbi', search: ['name', 'sku'], required: ['name', 'category'] },
  'suppliers':        { coll: 'suppliers',        singular: 'supplier',        prefix: 'sup', search: ['name', 'contact.email'], required: ['name'] },
  'job-invoices':     { coll: 'job_invoices',     singular: 'job_invoice',     prefix: 'jin', search: ['invoice_number', 'memo'], required: ['job_id'] },
  'job-payments':     { coll: 'job_payments',     singular: 'job_payment',     prefix: 'jpy', search: ['reference'], required: ['job_invoice_id', 'amount'] },
  'payment-terms':    { coll: 'payment_terms',    singular: 'payment_term',    prefix: 'pt',  search: ['name'], required: ['name'] },
  'tax-codes':        { coll: 'tax_codes',        singular: 'tax_code',        prefix: 'tx',  search: ['code', 'name'], required: ['code'] },
  'inventory-types':  { coll: 'inventory_types',  singular: 'inventory_type',  prefix: 'ity', search: ['name', 'code'], required: ['name', 'code'] },
  'inventory-items':  { coll: 'inventory_items',  singular: 'inventory_item',  prefix: 'itm', search: ['name', 'sku', 'location'], required: ['name', 'inventory_type_id'] },
  'contracts':        { coll: 'contracts',        singular: 'contract',        prefix: 'ctr', search: ['contract_number', 'title', 'memo'], required: ['job_id'] },
  'purchase-orders':  { coll: 'purchase_orders',  singular: 'purchase_order',  prefix: 'po',  search: ['po_number', 'memo'], required: ['supplier_id'] },
};

export const ENUMS = {
  customer_type: ['builder', 'homeowner', 'designer', 'dealer', 'commercial'],
  job_status: ['quoted', 'awaiting_deposit', 'ready_to_template', 'templated', 'fabricating', 'install_scheduled', 'complete'],
  category: ['material', 'fabrication', 'edge_profile', 'cutout', 'install', 'accessory'],
  unit: ['sqft', 'lf', 'each', 'slab', 'hour'],
  invoice_type: ['deposit', 'progress', 'final'],
  invoice_status: ['draft', 'open', 'partial', 'paid', 'void'],
  payment_method: ['check', 'card', 'ach', 'cash', 'other'],
  inventory_tracking: ['slab', 'quantity'],
  po_status: ['draft', 'sent', 'partially_received', 'received', 'cancelled'],
  contract_status: ['draft', 'sent', 'signed', 'complete', 'cancelled'],
  milestone_status: ['pending', 'completed', 'invoiced'],
};

// field -> collection it points at. "<name>_external_id" is accepted as an alias holding the QBO id.
const REFS = {
  customers:        { payment_term_id: 'payment_terms', tax_code_id: 'tax_codes' },
  jobs:             { customer_id: 'customers' },
  price_book_items: { preferred_supplier_id: 'suppliers', tax_code_id: 'tax_codes' },
  suppliers:        { payment_term_id: 'payment_terms' },
  job_invoices:     { job_id: 'jobs', customer_id: 'customers', payment_term_id: 'payment_terms', tax_code_id: 'tax_codes' },
  job_payments:     { job_invoice_id: 'job_invoices', job_id: 'jobs', customer_id: 'customers' },
  payment_terms:    {},
  tax_codes:        {},
  inventory_types:  {},
  inventory_items:  { inventory_type_id: 'inventory_types', preferred_supplier_id: 'suppliers', price_book_item_id: 'price_book_items' },
  purchase_orders:  { supplier_id: 'suppliers', job_id: 'jobs', payment_term_id: 'payment_terms' },
  contracts:        { job_id: 'jobs', customer_id: 'customers', tax_code_id: 'tax_codes' },
};
const LINE_REFS = { price_book_item_id: 'price_book_items', tax_code_id: 'tax_codes' };
const PO_LINE_REFS = { inventory_item_id: 'inventory_items', price_book_item_id: 'price_book_items' };

const SYSTEM_FIELDS = ['id', 'tenant_id', 'created_at', 'updated_at'];
const READ_ONLY = {
  job_invoices: ['subtotal', 'amount_paid', 'balance_due'],
  jobs: ['deposit_paid'],
  inventory_items: ['available', 'on_order', 'last_received_at'],
  purchase_orders: ['subtotal', 'receipts', 'received_date'],
  contracts: ['subtotal'],
};

class ApiError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
}

// ---------------------------------------------------------------- helpers

const nowIso = () => new Date().toISOString();
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));
const money = (n) => `$${r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);

export function normalizeExternalId(v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const s = String(v).trim();
  return /^qbo-/i.test(s) ? `QBO-${s.slice(4)}` : `QBO-${s}`;
}

const coll = (name) => db().collections[name];
const tenantRecords = (name, tenantId) => coll(name).filter((r) => r.tenant_id === tenantId);
const findById = (name, tenantId, id) => coll(name).find((r) => r.tenant_id === tenantId && r.id === id);
const findByExternal = (name, tenantId, extId) => coll(name).find((r) => r.tenant_id === tenantId && r.external_id === extId);

function publicView(r) {
  if (!r) return r;
  const { tenant_id, ...rest } = r;
  return rest;
}

function stableJson(r) {
  const { updated_at, ...rest } = r;
  return JSON.stringify(rest);
}

function num(v, field, { min } = {}) {
  if (v === undefined || v === null || v === '') return v === '' ? null : v;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ApiError(422, 'validation_error', `${field} must be a number`, { field, value: v });
  if (min !== undefined && n < min) throw new ApiError(422, 'validation_error', `${field} must be >= ${min}`, { field, value: v });
  return n;
}

function oneOf(v, field, list) {
  if (v === undefined || v === null) return v;
  if (!list.includes(v)) throw new ApiError(422, 'validation_error', `${field} must be one of: ${list.join(', ')}`, { field, value: v, allowed: list });
  return v;
}

// ---------------------------------------------------------------- events, logs, webhooks

// Events and logs are collected per request and persisted after the response is computed.
function broadcast(type, payload) {
  store.scope().events.push({ type, at: nowIso(), payload });
}

function emitChange(tenantId, objKey, action, record, extra = {}) {
  const def = OBJECTS[objKey];
  broadcast('change', { tenant_id: tenantId, object: objKey, singular: def.singular, action, id: record.id, external_id: record.external_id ?? null, source: record.source, label: labelFor(def.coll, record), at: nowIso(), ...extra });
  fireWebhooks(tenantId, `${def.singular}.${action}`, publicView(record));
}

// Webhooks are awaited before the request finishes (serverless functions freeze after responding).
function fireWebhooks(tenantId, event, data) {
  store.scope().pending.push(deliverWebhooks(tenantId, event, data));
}

function labelFor(collName, r) {
  switch (collName) {
    case 'customers': return r.display_name;
    case 'jobs': return r.job_name;
    case 'price_book_items': return r.name;
    case 'suppliers': return r.name;
    case 'job_invoices': return `${r.invoice_number} (${money(r.total)})`;
    case 'job_payments': return `${money(r.amount)} payment`;
    case 'payment_terms': return r.name;
    case 'tax_codes': return `${r.code} – ${r.name}`;
    case 'inventory_types': return r.name;
    case 'inventory_items': return r.name;
    case 'purchase_orders': return `${r.po_number} (${money(r.total)})`;
    case 'contracts': return `${r.contract_number} – ${r.title || ''} (${money(r.total)})`;
    default: return r.id;
  }
}

async function deliverWebhooks(tenantId, event, data) {
  // event names match loosely, so a subscription for contract_signed or contract-signed gets contract.signed
  const norm = (e) => String(e).toLowerCase().replace(/[._-]/g, '');
  const hooks = db().webhooks.filter((h) => h.tenant_id === tenantId && h.active && h.events.some((e) => e === '*' || norm(e) === norm(event)));
  for (const hook of hooks) {
    const body = JSON.stringify({ id: `evt_${crypto.randomUUID().slice(0, 12)}`, event, tenant_id: tenantId, created_at: nowIso(), data });
    const sig = crypto.createHmac('sha256', hook.secret).update(body).digest('hex');
    const started = Date.now();
    let status = 0; let error = null;
    try {
      const r = await fetch(hook.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-qxm-event': event, 'x-qxm-signature': `sha256=${sig}` }, body, signal: AbortSignal.timeout(5000) });
      status = r.status;
    } catch (e) { error = e.message; }
    pushLog({ kind: 'webhook', method: 'POST', path: hook.url, status, duration_ms: Date.now() - started, request_body: JSON.parse(body), response_body: error ? { error } : null, tenant_id: tenantId });
  }
}

function pushLog(entry) {
  const e = { id: crypto.randomUUID().slice(0, 8), at: nowIso(), ...entry };
  store.scope().logs.push(e);
  // the event carries a summary only; the console fetches bodies from /mock/logs/{id} on demand
  const { request_body, response_body, ...summary } = e;
  broadcast('log', summary);
}

const BODY_LIMIT = store.backend === 'redis' ? 6000 : 30000;
function truncateBody(b) {
  if (b === undefined || b === null) return b ?? null;
  const s = JSON.stringify(b);
  if (s.length <= BODY_LIMIT) return b;
  return { _truncated: true, preview: s.slice(0, BODY_LIMIT) };
}

// ---------------------------------------------------------------- timeline

function addTimeline(jobId, entry) {
  const tl = (db().timelines[jobId] ||= []);
  tl.push({ at: nowIso(), ...entry });
}

// ---------------------------------------------------------------- normalisation per object

function resolveRefs(collName, tenantId, input, out, warnings) {
  const refs = REFS[collName] || {};
  for (const [field, target] of Object.entries(refs)) {
    const alias = field.replace(/_id$/, '_external_id');
    if (input[alias] !== undefined) {
      const ext = normalizeExternalId(input[alias]);
      if (ext === null) { out[field] = null; }
      else {
        const found = findByExternal(target, tenantId, ext);
        if (!found) throw new ApiError(422, 'reference_not_found', `${alias} "${ext}" does not match any ${target.replace(/_/g, ' ')} in QXM. Sync that record first.`, { field: alias, external_id: ext, object: target });
        out[field] = found.id;
      }
      delete out[alias];
    } else if (input[field] !== undefined && input[field] !== null) {
      const found = findById(target, tenantId, input[field]);
      if (!found) throw new ApiError(422, 'reference_not_found', `${field} "${input[field]}" does not exist`, { field, value: input[field], object: target });
    }
  }
}

function normalizeLines(tenantId, lines, warnings) {
  if (!Array.isArray(lines)) throw new ApiError(422, 'validation_error', 'lines must be an array', { field: 'lines' });
  return lines.map((l, i) => {
    if (!isObj(l)) throw new ApiError(422, 'validation_error', `lines[${i}] must be an object`);
    const line = { ...l };
    for (const [field, target] of Object.entries(LINE_REFS)) {
      const alias = field.replace(/_id$/, '_external_id');
      if (line[alias] !== undefined) {
        const ext = normalizeExternalId(line[alias]);
        const found = ext && findByExternal(target, tenantId, ext);
        if (ext && !found) warnings.push(`lines[${i}].${alias} "${ext}" not found in QXM; line kept without a link`);
        line[field] = found ? found.id : null;
        delete line[alias];
      }
    }
    const item = line.price_book_item_id ? findById('price_book_items', tenantId, line.price_book_item_id) : null;
    line.line_no = i + 1;
    line.description = line.description ?? item?.name ?? '';
    line.qty = num(line.qty ?? 1, `lines[${i}].qty`);
    line.unit = line.unit ?? item?.unit ?? 'each';
    line.rate = num(line.rate ?? item?.unit_price ?? 0, `lines[${i}].rate`);
    line.amount = line.amount !== undefined && line.amount !== null ? r2(num(line.amount, `lines[${i}].amount`)) : r2(line.qty * line.rate);
    line.price_book_item_id = line.price_book_item_id ?? null;
    return line;
  });
}

function normalizePoLines(tenantId, lines, prevLines, warnings) {
  if (!Array.isArray(lines)) throw new ApiError(422, 'validation_error', 'lines must be an array', { field: 'lines' });
  return lines.map((l, i) => {
    if (!isObj(l)) throw new ApiError(422, 'validation_error', `lines[${i}] must be an object`);
    const line = { ...l };
    for (const [field, target] of Object.entries(PO_LINE_REFS)) {
      const alias = field.replace(/_id$/, '_external_id');
      if (line[alias] !== undefined) {
        const ext = normalizeExternalId(line[alias]);
        const found = ext && findByExternal(target, tenantId, ext);
        if (ext && !found) warnings.push(`lines[${i}].${alias} "${ext}" not found in QXM; line kept without a link`);
        line[field] = found ? found.id : null;
        delete line[alias];
      } else if (line[field]) {
        if (!findById(target, tenantId, line[field])) throw new ApiError(422, 'reference_not_found', `lines[${i}].${field} "${line[field]}" does not exist`, { field: `lines[${i}].${field}`, object: target });
      }
    }
    const item = line.inventory_item_id ? findById('inventory_items', tenantId, line.inventory_item_id) : null;
    line.inventory_item_id = line.inventory_item_id ?? null;
    line.price_book_item_id = line.price_book_item_id ?? item?.price_book_item_id ?? null;
    line.line_no = i + 1;
    line.description = line.description ?? item?.name ?? '';
    line.qty = num(line.qty ?? 1, `lines[${i}].qty`, { min: 0 });
    line.unit = line.unit ?? item?.unit ?? 'each';
    line.rate = r2(num(line.rate ?? item?.unit_cost ?? 0, `lines[${i}].rate`, { min: 0 }));
    line.amount = line.amount !== undefined && line.amount !== null ? r2(num(line.amount, `lines[${i}].amount`)) : r2(line.qty * line.rate);
    // received quantities belong to QXM: kept from the stored line when the same item stays on it
    const prev = prevLines?.[i];
    line.qty_received = prev && (prev.inventory_item_id ?? null) === line.inventory_item_id ? prev.qty_received || 0 : 0;
    return line;
  });
}

const PO_OPEN = ['sent', 'partially_received'];
const remaining = (l) => Math.max(0, r2(l.qty - (l.qty_received || 0)));

function onOrderFor(tenantId, itemId) {
  return r2(tenantRecords('purchase_orders', tenantId).filter((po) => PO_OPEN.includes(po.status))
    .flatMap((po) => po.lines).filter((l) => l.inventory_item_id === itemId).reduce((s, l) => s + remaining(l), 0));
}

// Receive into stock: receive = 'all' or [{ line_no, qty }]
function applyReceipt(rec, receive, receivedOn) {
  if (rec.status === 'cancelled') throw new ApiError(422, 'invalid_state', `${rec.po_number} is cancelled; nothing can be received on it`);
  const wanted = receive === 'all'
    ? rec.lines.filter((l) => remaining(l) > 0).map((l) => ({ line_no: l.line_no, qty: remaining(l) }))
    : receive;
  if (!Array.isArray(wanted)) throw new ApiError(422, 'validation_error', 'lines must be an array of {line_no, qty}', { field: 'lines' });
  const got = [];
  for (const [i, w] of wanted.entries()) {
    const line = rec.lines.find((l) => l.line_no === Number(w?.line_no));
    if (!line) throw new ApiError(422, 'validation_error', `lines[${i}].line_no ${w?.line_no} is not on ${rec.po_number}`, { field: `lines[${i}].line_no` });
    const qty = r2(num(w.qty ?? remaining(line), `lines[${i}].qty`, { min: 0 }));
    if (!qty) continue;
    line.qty_received = r2((line.qty_received || 0) + qty);
    got.push({ line_no: line.line_no, inventory_item_id: line.inventory_item_id, description: line.description, qty });
  }
  if (!got.length) throw new ApiError(422, 'nothing_to_receive', `Nothing left to receive on ${rec.po_number}`);
  const on = receivedOn || nowIso().slice(0, 10);
  rec.receipts = [...(rec.receipts || []), { received_on: on, lines: got }];
  return got;
}

// Move stock and on-order quantities after a purchase order changed (or was deleted: po = null).
function syncPoInventory(tenantId, prev, po) {
  const recv = (p) => {
    const m = new Map();
    for (const l of p?.lines || []) if (l.inventory_item_id) m.set(l.inventory_item_id, (m.get(l.inventory_item_id) || 0) + (l.qty_received || 0));
    return m;
  };
  const before = recv(prev); const after = recv(po);
  const ids = new Set([...before.keys(), ...after.keys()]);
  for (const id of ids) {
    const item = findById('inventory_items', tenantId, id);
    if (!item) continue;
    const old = stableJson(item);
    const delta = r2((after.get(id) || 0) - (before.get(id) || 0));
    if (delta) { item.on_hand = r2(item.on_hand + delta); item.last_received_at = nowIso(); }
    item.available = r2(item.on_hand - (item.committed || 0));
    item.on_order = onOrderFor(tenantId, id);
    if (stableJson(item) !== old) { item.updated_at = nowIso(); emitChange(tenantId, 'inventory-items', 'updated', item, delta ? { rule: 'stock_received' } : {}); }
  }
}

// erp_ref: the QuickBooks (or other ERP) record that Refold created for a QXM record.
function normErpRef(v, field = 'erp_ref') {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'string' || typeof v === 'number') v = { id: String(v) };
  if (!isObj(v) || v.id === undefined || v.id === null || v.id === '') throw new ApiError(422, 'validation_error', `${field} must be null or an object with an id, e.g. {"system": "quickbooks", "type": "Invoice", "id": "1043"}`, { field });
  return { system: v.system ?? 'quickbooks', type: v.type ?? null, id: String(v.id), doc_number: v.doc_number ?? null, url: v.url ?? null, synced_at: v.synced_at ?? nowIso() };
}

const SIGNED = ['signed', 'complete'];

// Milestone schedule: each milestone is a % of the contract total or a fixed amount.
function normalizeMilestones(rec, input, prevList, warnings) {
  const fromInput = 'milestones' in input;
  const list = fromInput ? input.milestones : (rec.milestones || []);
  if (list === null || list === undefined) return [];
  if (!Array.isArray(list)) throw new ApiError(422, 'validation_error', 'milestones must be an array', { field: 'milestones' });
  const prev = prevList || [];
  const out = list.map((m, i) => {
    if (!isObj(m)) throw new ApiError(422, 'validation_error', `milestones[${i}] must be an object`);
    let before = null;
    if (m.id) {
      before = prev.find((p) => p.id === m.id) || null;
      if (!before && fromInput) throw new ApiError(422, 'validation_error', `milestones[${i}].id ${m.id} is not on this contract (leave id out to add a milestone)`, { field: `milestones[${i}].id` });
    } else if (fromInput) before = null;
    const ms = { ...(before || {}), ...m };
    ms.id = before?.id ?? m.id ?? store.nextId('ms');
    ms.seq = i + 1;
    if (!ms.name) throw new ApiError(422, 'validation_error', `milestones[${i}].name is required`, { field: `milestones[${i}].name` });
    oneOf(ms.status, `milestones[${i}].status`, ENUMS.milestone_status);
    ms.status ??= 'pending';
    // the basis follows whichever of pct / amount the client changed; untouched milestones keep theirs
    const given = (k) => fromInput && m[k] !== undefined && m[k] !== null && (!before || before[k] !== m[k]);
    if (given('pct')) ms.basis = 'pct';
    else if (given('amount')) ms.basis = 'amount';
    else ms.basis = before?.basis ?? (ms.pct !== undefined && ms.pct !== null ? 'pct' : 'amount');
    if (ms.basis === 'pct') {
      ms.pct = num(ms.pct ?? 0, `milestones[${i}].pct`, { min: 0 });
      if (ms.pct > 100) throw new ApiError(422, 'validation_error', `milestones[${i}].pct must be between 0 and 100`, { field: `milestones[${i}].pct` });
      ms.amount = r2(rec.total * ms.pct / 100);
    } else {
      ms.amount = r2(num(ms.amount ?? 0, `milestones[${i}].amount`, { min: 0 }));
      ms.pct = rec.total > 0 ? r2((ms.amount / rec.total) * 100) : null;
    }
    ms.due_date ??= null;
    if ('erp_ref' in m) ms.erp_ref = normErpRef(m.erp_ref, `milestones[${i}].erp_ref`);
    ms.erp_ref ??= null;
    // writing an ERP invoice back onto a completed milestone marks it invoiced
    if ('erp_ref' in m && ms.erp_ref && ms.status === 'completed' && m.status === undefined) ms.status = 'invoiced';
    if (ms.status === 'pending') ms.completed_at = null;
    else ms.completed_at ??= nowIso();
    return ms;
  });
  const sum = r2(out.reduce((s, m) => s + m.amount, 0));
  if (fromInput && out.length && rec.total > 0 && Math.abs(sum - rec.total) > 0.01) warnings.push(`milestones add up to ${money(sum)}, not the contract total ${money(rec.total)}`);
  return out;
}

function shapeRecord(collName, tenantId, rec, input, isNew, warnings, existing, opts = {}) {
  switch (collName) {
    case 'customers':
      oneOf(rec.customer_type, 'customer_type', ENUMS.customer_type);
      rec.customer_type ??= rec.company_name ? 'builder' : 'homeowner';
      rec.active ??= true;
      rec.tax_exempt ??= false;
      break;
    case 'jobs':
      oneOf(rec.status, 'status', ENUMS.job_status);
      rec.status ??= 'quoted';
      rec.deposit_required_pct = num(rec.deposit_required_pct ?? 50, 'deposit_required_pct', { min: 0 });
      if (rec.deposit_required_pct > 100) throw new ApiError(422, 'validation_error', 'deposit_required_pct must be between 0 and 100', { field: 'deposit_required_pct' });
      rec.contract_amount = num(rec.contract_amount ?? null, 'contract_amount', { min: 0 });
      rec.deposit_paid ??= false;
      break;
    case 'price_book_items':
      oneOf(rec.category, 'category', ENUMS.category);
      oneOf(rec.unit, 'unit', ENUMS.unit);
      rec.unit ??= 'each';
      rec.unit_price = r2(num(rec.unit_price ?? 0, 'unit_price', { min: 0 }));
      rec.cost = rec.cost === null || rec.cost === undefined ? null : r2(num(rec.cost, 'cost', { min: 0 }));
      rec.active ??= true;
      rec.taxable ??= true;
      break;
    case 'suppliers':
      rec.active ??= true;
      break;
    case 'payment_terms':
      rec.due_days = num(rec.due_days ?? 0, 'due_days', { min: 0 });
      rec.discount_pct = num(rec.discount_pct ?? 0, 'discount_pct', { min: 0 });
      rec.discount_days = num(rec.discount_days ?? 0, 'discount_days', { min: 0 });
      rec.active ??= true;
      break;
    case 'tax_codes':
      rec.rate_pct = num(rec.rate_pct ?? 0, 'rate_pct', { min: 0 });
      rec.taxable ??= rec.rate_pct > 0;
      rec.active ??= true;
      break;
    case 'job_invoices': {
      oneOf(rec.invoice_type, 'invoice_type', ENUMS.invoice_type);
      oneOf(rec.status, 'status', ENUMS.invoice_status);
      rec.invoice_type ??= 'progress';
      const job = rec.job_id ? findById('jobs', tenantId, rec.job_id) : null;
      if (job && !rec.customer_id) rec.customer_id = job.customer_id;
      if (isNew && !rec.invoice_number) rec.invoice_number = store.nextNumber('inv_no', 'INV-');
      if ('lines' in input || isNew) rec.lines = normalizeLines(tenantId, rec.lines ?? [], warnings);
      rec.subtotal = r2(rec.lines.reduce((s, l) => s + (l.amount || 0), 0));
      if (input.tax_total !== undefined) rec.tax_total = r2(num(input.tax_total, 'tax_total'));
      else if ('lines' in input || 'tax_code_id' in input || isNew) {
        const tax = rec.tax_code_id ? findById('tax_codes', tenantId, rec.tax_code_id) : null;
        rec.tax_total = r2(tax ? rec.subtotal * (tax.rate_pct / 100) : 0);
      }
      if (input.total !== undefined) rec.total = r2(num(input.total, 'total'));
      else if (isNew || 'lines' in input || 'tax_total' in input || 'tax_code_id' in input) rec.total = r2(rec.subtotal + (rec.tax_total || 0));
      rec.status ??= 'open';
      applyInvoicePayments(rec);
      break;
    }
    case 'contracts': {
      oneOf(rec.status, 'status', ENUMS.contract_status);
      rec.status ??= 'draft';
      const job = rec.job_id ? findById('jobs', tenantId, rec.job_id) : null;
      if (job && !rec.customer_id) rec.customer_id = job.customer_id;
      if (isNew && !rec.contract_number) rec.contract_number = store.nextNumber('ctr_no', 'CTR-');
      rec.title ??= job?.job_name ?? null;
      if ('lines' in input || isNew) rec.lines = normalizeLines(tenantId, rec.lines ?? [], warnings);
      rec.subtotal = r2(rec.lines.reduce((s, l) => s + (l.amount || 0), 0));
      if (input.tax_total !== undefined) rec.tax_total = r2(num(input.tax_total, 'tax_total'));
      else if ('lines' in input || 'tax_code_id' in input || isNew) {
        const tax = rec.tax_code_id ? findById('tax_codes', tenantId, rec.tax_code_id) : null;
        rec.tax_total = r2(tax ? rec.subtotal * (tax.rate_pct / 100) : 0);
      }
      if (input.total !== undefined) rec.total = r2(num(input.total, 'total'));
      else if (isNew || 'lines' in input || 'tax_total' in input || 'tax_code_id' in input) rec.total = r2(rec.subtotal + (rec.tax_total || 0));
      if ('erp_ref' in input) rec.erp_ref = normErpRef(input.erp_ref);
      rec.erp_ref ??= null;
      rec.milestones = normalizeMilestones(rec, input, existing?.milestones, warnings);
      if (opts.completeMilestone) {
        const ms = rec.milestones.find((m) => m.id === opts.completeMilestone);
        if (!ms) throw new ApiError(404, 'not_found', `Milestone ${opts.completeMilestone} is not on ${rec.contract_number}`);
        if (ms.status !== 'pending') throw new ApiError(409, 'already_completed', `Milestone "${ms.name}" is already ${ms.status}`, { milestone_id: ms.id, status: ms.status });
        ms.status = 'completed';
        ms.completed_at = opts.completedAt || nowIso();
        if (opts.note) ms.note = opts.note;
      }
      const wasSigned = SIGNED.includes(existing?.status);
      const newlyDone = rec.milestones.filter((m) => m.status !== 'pending' && !(existing?.milestones || []).some((p) => p.id === m.id && p.status !== 'pending'));
      if (newlyDone.length && !SIGNED.includes(rec.status)) throw new ApiError(422, 'contract_not_signed', `${rec.contract_number} is ${rec.status}; milestones can only be completed on a signed contract`, { status: rec.status });
      if (SIGNED.includes(rec.status) && !wasSigned) {
        rec.signed_at = input.signed_at ?? rec.signed_at ?? nowIso();
        rec.signed_by ??= null;
      }
      if (rec.status === 'signed' && rec.milestones.length && rec.milestones.every((m) => m.status !== 'pending')) rec.status = 'complete';
      rec.signed_at ??= null;
      rec.signed_by ??= null;
      rec.memo ??= null;
      break;
    }
    case 'inventory_types':
      oneOf(rec.tracking, 'tracking', ENUMS.inventory_tracking);
      oneOf(rec.unit, 'unit', ENUMS.unit);
      rec.tracking ??= 'quantity';
      rec.unit ??= rec.tracking === 'slab' ? 'slab' : 'each';
      rec.description ??= null;
      rec.active ??= true;
      break;
    case 'inventory_items': {
      oneOf(rec.unit, 'unit', ENUMS.unit);
      const type = rec.inventory_type_id ? findById('inventory_types', tenantId, rec.inventory_type_id) : null;
      rec.unit ??= type?.unit ?? 'each';
      rec.on_hand = r2(num(rec.on_hand ?? 0, 'on_hand'));
      rec.committed = r2(num(rec.committed ?? 0, 'committed', { min: 0 }));
      rec.reorder_point = num(rec.reorder_point ?? 0, 'reorder_point', { min: 0 });
      rec.unit_cost = rec.unit_cost === null || rec.unit_cost === undefined ? null : r2(num(rec.unit_cost, 'unit_cost', { min: 0 }));
      rec.available = r2(rec.on_hand - rec.committed);
      rec.on_order = onOrderFor(tenantId, rec.id);
      rec.attributes ??= {};
      rec.location ??= null;
      rec.last_received_at ??= null;
      rec.active ??= true;
      break;
    }
    case 'purchase_orders': {
      oneOf(rec.status, 'status', ENUMS.po_status);
      rec.status ??= 'draft';
      if (isNew && !rec.po_number) rec.po_number = store.nextNumber('po_no', 'PO-');
      rec.order_date ??= nowIso().slice(0, 10);
      rec.expected_date ??= null;
      rec.job_id ??= null;
      rec.memo ??= null;
      rec.receipts ??= [];
      if ('lines' in input || isNew) rec.lines = normalizePoLines(tenantId, rec.lines ?? [], existing?.lines, warnings);
      // "status": "received" from a client means everything arrived
      const wantsAll = input.status === 'received' && rec.lines.some((l) => remaining(l) > 0);
      if (opts.receive || wantsAll) applyReceipt(rec, opts.receive || 'all', opts.receivedOn);
      rec.subtotal = r2(rec.lines.reduce((s, l) => s + (l.amount || 0), 0));
      if (input.tax_total !== undefined) rec.tax_total = r2(num(input.tax_total, 'tax_total'));
      rec.tax_total ??= 0;
      if (input.total !== undefined) rec.total = r2(num(input.total, 'total'));
      else rec.total = r2(rec.subtotal + (rec.tax_total || 0));
      if (rec.status !== 'cancelled' && rec.lines.length) {
        const any = rec.lines.some((l) => l.qty_received > 0);
        const all = rec.lines.every((l) => remaining(l) === 0);
        if (all && any) rec.status = 'received';
        else if (any) rec.status = 'partially_received';
        else if (['received', 'partially_received'].includes(rec.status)) rec.status = 'sent';
      }
      if ('erp_ref' in input) rec.erp_ref = normErpRef(input.erp_ref);
      rec.erp_ref ??= null;
      rec.received_date = rec.status === 'received' ? (existing?.received_date ?? rec.receipts.at(-1)?.received_on ?? nowIso().slice(0, 10)) : null;
      break;
    }
    case 'job_payments': {
      rec.amount = r2(num(rec.amount, 'amount', { min: 0.01 }));
      oneOf(rec.method, 'method', ENUMS.payment_method);
      rec.method ??= 'check';
      rec.paid_on ??= nowIso().slice(0, 10);
      const inv = rec.job_invoice_id ? findById('job_invoices', tenantId, rec.job_invoice_id) : null;
      if (inv) { rec.job_id ??= inv.job_id; rec.customer_id ??= inv.customer_id; }
      break;
    }
  }
}

function applyInvoicePayments(inv) {
  const paid = coll('job_payments').filter((p) => p.tenant_id === inv.tenant_id && p.job_invoice_id === inv.id).reduce((s, p) => s + p.amount, 0);
  inv.amount_paid = r2(paid);
  inv.balance_due = r2(inv.total - inv.amount_paid);
  if (inv.status === 'void' || (inv.status === 'draft' && paid === 0)) return;
  if (inv.total > 0 && inv.balance_due <= 0.004) inv.status = 'paid';
  else if (paid > 0) inv.status = 'partial';
  else inv.status = 'open';
}

// ---------------------------------------------------------------- business rules

function setJobStatus(job, to, message, extra = {}) {
  const from = job.status;
  if (from === to) return false;
  job.status = to;
  job.updated_at = nowIso();
  addTimeline(job.id, { type: 'status_change', from, to, message, ...extra });
  broadcast('job_status', { tenant_id: job.tenant_id, job_id: job.id, from, to, message });
  fireWebhooks(job.tenant_id, 'job.status_changed', { job_id: job.id, from, to, message });
  return true;
}

// Deposit invoice issued: quoted -> awaiting_deposit
function onInvoiceWritten(inv, prev) {
  if (inv.invoice_type !== 'deposit' || inv.status === 'void' || inv.status === 'draft') return;
  const job = findById('jobs', inv.tenant_id, inv.job_id);
  if (!job) return;
  if (!prev) addTimeline(job.id, { type: 'invoice', message: `Deposit invoice ${inv.invoice_number} issued for ${money(inv.total)}`, ref: inv.id });
  if (job.status === 'quoted' && !job.deposit_paid) {
    setJobStatus(job, 'awaiting_deposit', `Waiting on deposit (${inv.invoice_number})`, { ref: inv.id });
    emitChange(job.tenant_id, 'jobs', 'updated', job);
  }
  evaluateDeposit(job);
}

// The rule from the spec: when payments on the job's deposit invoice(s) reach
// deposit_required_pct, mark deposit_paid, move the job to ready_to_template and log it.
function evaluateDeposit(job, trigger) {
  const depositInvoices = coll('job_invoices').filter((i) => i.tenant_id === job.tenant_id && i.job_id === job.id && i.invoice_type === 'deposit' && i.status !== 'void');
  if (!depositInvoices.length) return;
  const paid = r2(depositInvoices.reduce((s, i) => s + i.amount_paid, 0));
  const basis = job.contract_amount > 0 ? 'contract' : 'deposit_invoice';
  const required = basis === 'contract'
    ? r2(job.contract_amount * job.deposit_required_pct / 100)
    : r2(depositInvoices.reduce((s, i) => s + i.total, 0));
  const pctOfContract = basis === 'contract' && job.contract_amount ? r2((paid / job.contract_amount) * 100) : null;

  if (!job.deposit_paid && required > 0 && paid + 0.004 >= required) {
    job.deposit_paid = true;
    job.updated_at = nowIso();
    const why = basis === 'contract'
      ? `${money(paid)} paid = ${pctOfContract}% of ${money(job.contract_amount)} contract (needs ${job.deposit_required_pct}%)`
      : `${money(paid)} paid of ${money(required)} deposit invoiced`;
    addTimeline(job.id, { type: 'deposit_met', message: `Deposit requirement met: ${why}`, ref: trigger ?? null, paid, required });
    fireWebhooks(job.tenant_id, 'job.deposit_paid', { job_id: job.id, paid, required });
    if (['quoted', 'awaiting_deposit'].includes(job.status)) setJobStatus(job, 'ready_to_template', 'Deposit received – ready to schedule templating', { ref: trigger ?? null });
    emitChange(job.tenant_id, 'jobs', 'updated', job, { rule: 'deposit_met' });
  } else if (job.deposit_paid && paid + 0.004 < required && trigger) {
    job.deposit_paid = false;
    job.updated_at = nowIso();
    addTimeline(job.id, { type: 'deposit_reversed', message: `Deposit no longer met: ${money(paid)} paid of ${money(required)} required`, ref: trigger });
    emitChange(job.tenant_id, 'jobs', 'updated', job, { rule: 'deposit_reversed' });
  }
}

function onPaymentChanged(tenantId, invoiceIds, payment, action) {
  for (const invId of new Set(invoiceIds.filter(Boolean))) {
    const inv = findById('job_invoices', tenantId, invId);
    if (!inv) continue;
    const before = stableJson(inv);
    applyInvoicePayments(inv);
    if (stableJson(inv) !== before) { inv.updated_at = nowIso(); emitChange(tenantId, 'job-invoices', 'updated', inv); }
    const job = findById('jobs', tenantId, inv.job_id);
    if (!job) continue;
    if (action === 'created' && payment.job_invoice_id === inv.id) {
      addTimeline(job.id, { type: 'payment', message: `Payment of ${money(payment.amount)} received on ${inv.invoice_number}${payment.reference ? ` (${payment.method} ${payment.reference})` : ''}`, ref: payment.id });
    }
    if (inv.invoice_type === 'deposit') evaluateDeposit(job, payment.id);
  }
}

function onPurchaseOrderWritten(tenantId, po, prev) {
  syncPoInventory(tenantId, prev, po);
  const newReceipts = (po.receipts || []).slice((prev?.receipts || []).length);
  if (!newReceipts.length) return;
  const lines = newReceipts.flatMap((r) => r.lines);
  const what = lines.map((l) => `${l.qty} × ${l.description}`).join(', ');
  fireWebhooks(tenantId, 'purchase_order.received', { purchase_order_id: po.id, po_number: po.po_number, status: po.status, lines });
  const job = po.job_id ? findById('jobs', tenantId, po.job_id) : null;
  if (job) addTimeline(job.id, { type: 'material_received', message: `Material received on ${po.po_number}: ${what}`, ref: po.id });
}

// contract.signed and milestone.completed: the triggers for the QXM → QuickBooks workflows.
function onContractWritten(tenantId, ctr, prev) {
  const job = ctr.job_id ? findById('jobs', tenantId, ctr.job_id) : null;
  if (SIGNED.includes(ctr.status) && !SIGNED.includes(prev?.status)) {
    fireWebhooks(tenantId, 'contract.signed', publicView(ctr));
    broadcast('contract_signed', { tenant_id: tenantId, contract_id: ctr.id, contract_number: ctr.contract_number, title: ctr.title, total: ctr.total, signed_by: ctr.signed_by });
    if (job) {
      addTimeline(job.id, { type: 'contract_signed', message: `Contract ${ctr.contract_number} signed${ctr.signed_by ? ` by ${ctr.signed_by}` : ''} for ${money(ctr.total)}`, ref: ctr.id });
      if (!job.contract_amount) { job.contract_amount = ctr.total; job.updated_at = nowIso(); emitChange(tenantId, 'jobs', 'updated', job); }
    }
  }
  for (const ms of ctr.milestones) {
    const before = (prev?.milestones || []).find((p) => p.id === ms.id);
    if (ms.status === 'pending' || (before && before.status !== 'pending')) continue;
    const payload = { contract_id: ctr.id, contract_number: ctr.contract_number, contract_erp_ref: ctr.erp_ref, job_id: ctr.job_id, customer_id: ctr.customer_id, milestone: ms, amount_to_invoice: ms.amount };
    fireWebhooks(tenantId, 'milestone.completed', payload);
    broadcast('milestone_completed', { tenant_id: tenantId, contract_id: ctr.id, contract_number: ctr.contract_number, job_id: ctr.job_id, name: ms.name, amount: ms.amount });
    if (job) addTimeline(job.id, { type: 'milestone_completed', message: `Milestone "${ms.name}" completed on ${ctr.contract_number}: ${money(ms.amount)} ready to invoice`, ref: ctr.id });
  }
}

// ---------------------------------------------------------------- generic write

function writeRecord(tenantId, objKey, existing, input, { externalId, receive, receivedOn, completeMilestone, completedAt, note } = {}) {
  const def = OBJECTS[objKey];
  const collName = def.coll;
  if (!isObj(input)) throw new ApiError(400, 'invalid_body', 'Request body must be a JSON object');
  const warnings = [];
  const body = clone(input);
  for (const f of SYSTEM_FIELDS) delete body[f];
  for (const f of READ_ONLY[collName] || []) delete body[f];
  if (externalId !== undefined) body.external_id = externalId;
  if (body.external_id !== undefined) body.external_id = normalizeExternalId(body.external_id);

  resolveRefs(collName, tenantId, input, body, warnings);

  const isNew = !existing;
  const rec = isNew ? {} : clone(existing);
  for (const [k, v] of Object.entries(body)) {
    rec[k] = isObj(v) && isObj(rec[k]) ? { ...rec[k], ...v } : v;
  }
  if (isNew) {
    rec.id = store.nextId(def.prefix);
    rec.tenant_id = tenantId;
    rec.created_at = nowIso();
  }
  rec.external_id ??= null;
  rec.external_sync_token = rec.external_sync_token === undefined || rec.external_sync_token === null ? null : String(rec.external_sync_token);
  rec.source = body.source ?? rec.source ?? (rec.external_id ? 'quickbooks' : 'qxm');

  if (rec.external_id) {
    const clash = findByExternal(collName, tenantId, rec.external_id);
    if (clash && clash.id !== rec.id) throw new ApiError(409, 'duplicate_external_id', `${def.singular} with external_id ${rec.external_id} already exists (${clash.id}). Use PUT /api/v1/${objKey}/external/${rec.external_id} to update it.`, { existing_id: clash.id });
  }

  shapeRecord(collName, tenantId, rec, body, isNew, warnings, existing, { receive, receivedOn, completeMilestone, completedAt, note });

  const missing = def.required.filter((f) => rec[f] === undefined || rec[f] === null || rec[f] === '');
  if (missing.length) throw new ApiError(422, 'validation_error', `Missing required field(s): ${missing.join(', ')}`, { missing });

  if (!isNew && stableJson(rec) === stableJson(existing)) {
    return { record: existing, result: 'unchanged', warnings };
  }
  rec.updated_at = nowIso();

  const list = coll(collName);
  if (isNew) list.push(rec);
  else list[list.findIndex((r) => r.id === rec.id)] = rec;

  // side effects
  if (collName === 'jobs') {
    if (isNew) addTimeline(rec.id, { type: 'created', from: null, to: rec.status, message: rec.source === 'quickbooks' ? `Job created from QuickBooks (${rec.external_id})` : 'Job created in QXM' });
    else if (existing.status !== rec.status) addTimeline(rec.id, { type: 'status_change', from: existing.status, to: rec.status, message: 'Status updated via API' });
    if (!isNew && (existing.contract_amount !== rec.contract_amount || existing.deposit_required_pct !== rec.deposit_required_pct)) evaluateDeposit(rec);
  }
  emitChange(tenantId, objKey, isNew ? 'created' : 'updated', rec);
  if (collName === 'job_invoices') onInvoiceWritten(rec, existing);
  if (collName === 'job_payments') onPaymentChanged(tenantId, [rec.job_invoice_id, existing?.job_invoice_id], rec, isNew ? 'created' : 'updated');
  if (collName === 'purchase_orders') onPurchaseOrderWritten(tenantId, rec, existing);
  if (collName === 'contracts') onContractWritten(tenantId, rec, existing);

 
  return { record: rec, result: isNew ? 'created' : 'updated', warnings };
}

function deleteRecord(tenantId, objKey, rec) {
  const def = OBJECTS[objKey];
  const blockers = {
    customers: [['jobs', 'customer_id'], ['job_invoices', 'customer_id']],
    jobs: [['job_invoices', 'job_id'], ['purchase_orders', 'job_id'], ['contracts', 'job_id']],
    job_invoices: [['job_payments', 'job_invoice_id']],
    payment_terms: [['customers', 'payment_term_id'], ['suppliers', 'payment_term_id']],
    tax_codes: [['customers', 'tax_code_id'], ['job_invoices', 'tax_code_id']],
    suppliers: [['price_book_items', 'preferred_supplier_id'], ['purchase_orders', 'supplier_id'], ['inventory_items', 'preferred_supplier_id']],
    price_book_items: [['inventory_items', 'price_book_item_id']],
    inventory_types: [['inventory_items', 'inventory_type_id']],
  }[def.coll] || [];
  for (const [c, f] of blockers) {
    const n = tenantRecords(c, tenantId).filter((r) => r[f] === rec.id).length;
    if (n) throw new ApiError(409, 'in_use', `Cannot delete ${def.singular} ${rec.id}: ${n} ${c.replace(/_/g, ' ')} still reference it. Deactivate it instead (PATCH {"active": false}).`, { referenced_by: c, count: n });
  }
  if (def.coll === 'inventory_items') {
    const n = tenantRecords('purchase_orders', tenantId).filter((po) => po.lines.some((l) => l.inventory_item_id === rec.id)).length;
    if (n) throw new ApiError(409, 'in_use', `Cannot delete inventory item ${rec.id}: it is on ${n} purchase order(s). Deactivate it instead (PATCH {"active": false}).`, { referenced_by: 'purchase_orders', count: n });
  }
  if (def.coll === 'contracts' && SIGNED.includes(rec.status)) {
    throw new ApiError(409, 'in_use', `Cannot delete ${rec.contract_number}: it is signed. Cancel it instead (PATCH {"status": "cancelled"}).`);
  }
  if (def.coll === 'purchase_orders' && rec.lines.some((l) => l.qty_received > 0)) {
    throw new ApiError(409, 'in_use', `Cannot delete ${rec.po_number}: stock has been received on it. Cancel it instead (PATCH {"status": "cancelled"}).`);
  }
  const list = coll(def.coll);
  list.splice(list.findIndex((r) => r.id === rec.id), 1);
  if (def.coll === 'jobs') delete db().timelines[rec.id];
  if (def.coll === 'purchase_orders') syncPoInventory(tenantId, rec, null);
  emitChange(tenantId, objKey, 'deleted', rec);
  if (def.coll === 'job_payments') onPaymentChanged(tenantId, [rec.job_invoice_id], rec, 'deleted');
 
}

// ---------------------------------------------------------------- auth

const rateWindows = new Map();

function issueToken(tenantId, subject, grant) {
  const ttl = db().settings.token_ttl_seconds;
  const access = `qxm_at_${crypto.randomBytes(18).toString('hex')}`;
  const refresh = `qxm_rt_${crypto.randomBytes(18).toString('hex')}`;
  db().tokens[access] = { tenant_id: tenantId, subject, grant, expires_at: Date.now() + ttl * 1000 };
  if (grant !== 'client_credentials') db().refresh_tokens[refresh] = { tenant_id: tenantId, subject, grant };
  // prune expired tokens
  for (const [k, v] of Object.entries(db().tokens)) if (v.expires_at < Date.now()) delete db().tokens[k];
 
  const out = { access_token: access, token_type: 'Bearer', expires_in: ttl, scope: 'read write' };
  if (grant !== 'client_credentials') out.refresh_token = refresh;
  return out;
}

function oauthError(status, error, description) {
  const e = new ApiError(status, error, description);
  e.oauth = true;
  return e;
}

function handleToken(ctx) {
  const b = ctx.body || {};
  let clientId = b.client_id; let clientSecret = b.client_secret;
  const basic = (ctx.req.headers.authorization || '').match(/^Basic\s+(.+)$/i);
  if (basic) { const [id, ...rest] = Buffer.from(basic[1], 'base64').toString().split(':'); clientId = id; clientSecret = rest.join(':'); }
  const grant = b.grant_type;
  const s = db().settings;

  if (grant === 'client_credentials') {
    const client = db().oauth_clients.find((c) => c.client_id === clientId);
    if (!client || client.client_secret !== clientSecret || s.force_auth_failure) throw oauthError(401, 'invalid_client', 'Client authentication failed: unknown client_id or wrong client_secret.');
    return issueToken(client.tenant_id, client.client_id, grant);
  }
  if (grant === 'password') {
    if (clientId) {
      const client = db().oauth_clients.find((c) => c.client_id === clientId);
      if (!client || (clientSecret !== undefined && client.client_secret !== clientSecret)) throw oauthError(401, 'invalid_client', 'Client authentication failed.');
    }
    const user = db().users.find((u) => u.email.toLowerCase() === String(b.username || '').toLowerCase());
    if (!user || user.password !== b.password || s.force_auth_failure) throw oauthError(400, 'invalid_grant', 'The username/password couple is invalid.');
    return issueToken(user.tenant_id, user.email, grant);
  }
  if (grant === 'refresh_token') {
    const rt = db().refresh_tokens[b.refresh_token];
    if (!rt) throw oauthError(400, 'invalid_grant', 'Refresh token is invalid or was revoked.');
    delete db().refresh_tokens[b.refresh_token];
    return issueToken(rt.tenant_id, rt.subject, rt.grant);
  }
  throw oauthError(400, 'unsupported_grant_type', 'grant_type must be client_credentials, password or refresh_token.');
}

function authenticate(ctx) {
  const h = ctx.req.headers;
  // The sandbox console: reads are open (the data is fictional), writes need admin.
  if (ctx.console) {
    if (!['GET', 'HEAD'].includes(ctx.req.method)) requireAdmin(ctx.req);
    return { tenant_id: db().tenants[0].id, subject: 'console', via: 'console' };
  }
  const apiKey = h['x-api-key'];
  if (apiKey) {
    const k = db().api_keys.find((x) => x.key === apiKey);
    if (!k) throw new ApiError(401, 'unauthorized', 'Invalid API key');
    return { tenant_id: k.tenant_id, subject: `api_key:${k.name}`, via: 'api_key' };
  }
  const m = (h.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!m) throw new ApiError(401, 'unauthorized', 'Missing credentials. Send "Authorization: Bearer <access_token>" (get one from POST /oauth/token) or an X-API-Key header.');
  const t = db().tokens[m[1]];
  if (!t) throw new ApiError(401, 'invalid_token', 'Access token is invalid');
  if (t.expires_at < Date.now()) throw new ApiError(401, 'token_expired', 'Access token has expired; request a new one');
  return { tenant_id: t.tenant_id, subject: t.subject, via: 'bearer' };
}

// ---------------------------------------------------------------- list / query

function listRecords(objKey, tenantId, q) {
  const def = OBJECTS[objKey];
  let rows = tenantRecords(def.coll, tenantId);
  if (q.updated_since) {
    const t = Date.parse(q.updated_since);
    if (Number.isNaN(t)) throw new ApiError(400, 'invalid_parameter', 'updated_since must be an ISO-8601 timestamp', { parameter: 'updated_since' });
    rows = rows.filter((r) => Date.parse(r.updated_at) > t);
  }
  for (const f of ['status', 'customer_id', 'job_id', 'job_invoice_id', 'source', 'category', 'invoice_type', 'customer_type', 'inventory_type_id', 'supplier_id', 'tracking']) {
    if (q[f]) rows = rows.filter((r) => String(r[f]) === q[f]);
  }
  if (q.external_id) { const e = normalizeExternalId(q.external_id); rows = rows.filter((r) => r.external_id === e); }
  if (q.active !== undefined) rows = rows.filter((r) => String(r.active) === q.active);
  if (q.erp_ref_missing === 'true') rows = rows.filter((r) => !r.erp_ref);
  if (q.erp_ref_missing === 'false') rows = rows.filter((r) => r.erp_ref);
  if (q.milestone_status && def.coll === 'contracts') rows = rows.filter((r) => r.milestones.some((m) => m.status === q.milestone_status));
  if (q.low_stock === 'true' && def.coll === 'inventory_items') rows = rows.filter((r) => r.reorder_point > 0 && r.available <= r.reorder_point);
  if (q.q) {
    const needle = q.q.toLowerCase();
    rows = rows.filter((r) => def.search.some((p) => String(getPath(r, p) ?? '').toLowerCase().includes(needle)) || (r.external_id || '').toLowerCase().includes(needle) || r.id.includes(needle));
  }
  const sort = q.sort || '-updated_at';
  const desc = sort.startsWith('-');
  const key = sort.replace(/^-/, '');
  rows = [...rows].sort((a, b) => {
    const av = a[key] ?? ''; const bv = b[key] ?? '';
    return (av > bv ? 1 : av < bv ? -1 : 0) * (desc ? -1 : 1);
  });
  const limit = Math.min(Math.max(parseInt(q.limit || '50', 10) || 50, 1), 200);
  const page = Math.max(parseInt(q.page || '1', 10) || 1, 1);
  const total = rows.length;
  const data = rows.slice((page - 1) * limit, page * limit).map(publicView);
  const hasMore = page * limit < total;
  return { data, page, limit, total, has_more: hasMore, next_page: hasMore ? page + 1 : null };
}

// ---------------------------------------------------------------- HTTP plumbing

function parseRaw(raw, ct) {
  if (!raw) return undefined;
  if ((ct || '').includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw));
  try { return JSON.parse(raw); } catch { throw new ApiError(400, 'invalid_json', 'Request body is not valid JSON'); }
}

function readBody(req) {
  const ct = req.headers['content-type'] || '';
  // On Vercel the Node helpers may already have parsed the body.
  if (req.body !== undefined) {
    const b = req.body;
    if (b === null || b === '') return Promise.resolve(undefined);
    if (Buffer.isBuffer(b) || typeof b === 'string') return Promise.resolve(parseRaw(b.toString('utf8'), ct));
    return Promise.resolve(b);
  }
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 5e6) { reject(new ApiError(413, 'payload_too_large', 'Body exceeds 5 MB')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(parseRaw(Buffer.concat(chunks).toString('utf8'), ct)); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function serveStatic(ctx) {
  const p = ctx.url.pathname === '/' ? '/index.html' : ctx.url.pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return false;
  ctx.res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  ctx.res.end(fs.readFileSync(file));
  return true;
}

// Responses are buffered and written once state is saved.
function send(ctx, status, body, headers = {}) {
  ctx.status = status; ctx.responseBody = body; ctx.headers = { ...ctx.headers, ...headers };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isRemote(req) {
  const h = req.headers;
  if (h['x-forwarded-for'] || h['cf-connecting-ip'] || h['x-real-ip'] || h['x-forwarded-host']) return true;
  const ip = req.socket?.remoteAddress || '';
  return !(ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// The console served by this deployment: it sends X-QXM-Console and its page's origin.
function fromOwnConsole(req) {
  if (req.headers['x-qxm-console'] !== '1') return false;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const src = req.headers.origin || req.headers.referer;
  try { return !!src && new URL(src).host === host; } catch { return false; }
}

// Admin = the machine running the mock, the console of this deployment, or anyone presenting MOCK_ADMIN_TOKEN.
function isAdmin(req) {
  if (!isRemote(req) || process.env.MOCK_ALLOW_REMOTE_ADMIN === '1') return true;
  if (fromOwnConsole(req)) return true;
  return !!ADMIN_TOKEN && safeEqual(req.headers['x-mock-admin-token'], ADMIN_TOKEN);
}

function requireAdmin(req) {
  if (isAdmin(req)) return;
  throw new ApiError(403, 'admin_required', ADMIN_TOKEN
    ? 'This needs the sandbox admin token: send it in the X-Mock-Admin-Token header (the console stores it on the Developer page).'
    : 'Admin actions are disabled on this deployment: set MOCK_ADMIN_TOKEN to enable them.');
}

function baseUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

// ---------------------------------------------------------------- router

// Stores created before a collection existed get the baseline records for it (non-destructive;
// saved with the next write). Lets a hosted sandbox pick up new objects without a reset.
const BACKFILLS = ['contracts_1109_1112', 'contracts_1109_1112_unsigned', 'jobs_3021_3025'];

function backfill(d) {
  const missing = Object.values(OBJECTS).map((def) => def.coll).filter((c) => !d.collections[c]);
  const oldPos = (d.collections.purchase_orders || []).filter((p) => !('erp_ref' in p));
  // one-time additions of seed records to a store that already has the collection (never re-added once applied)
  const pending = BACKFILLS.filter((b) => !(d.backfills || []).includes(b) && d.seed_mode !== 'empty');
  if (!missing.length && !oldPos.length && !pending.length) return;
  const seed = buildSeed(d.seed_mode === 'empty' ? 'empty' : 'seed');
  if (pending.includes('contracts_1109_1112') && !missing.includes('contracts')) {
    const have = d.collections.contracts;
    for (const ctr of seed.collections.contracts.filter((x) => ['ctr_1109', 'ctr_1110', 'ctr_1111', 'ctr_1112'].includes(x.id))) {
      if (have.some((x) => x.id === ctr.id || x.contract_number === ctr.contract_number)) continue;
      have.push(ctr);
      const tl = (d.timelines[ctr.job_id] ||= []);
      for (const e of seed.timelines[ctr.job_id] || []) if (e.ref === ctr.id && !tl.some((x) => x.ref === e.ref && x.type === e.type && x.at === e.at)) tl.push(e);
      tl.sort((x, y) => x.at.localeCompare(y.at));
    }
    for (const k of ['ctr', 'ctr_no', 'ms']) d.counters[k] = Math.max(d.counters[k] ?? 0, seed.counters[k]);
  }
  if (pending.includes('contracts_1109_1112_unsigned') && !missing.includes('contracts')) {
    // CTR-1109/1110/1112 first went out signed; reissue them unsigned unless someone has touched them since
    const have = d.collections.contracts;
    for (const ctr of seed.collections.contracts.filter((x) => ['ctr_1109', 'ctr_1110', 'ctr_1112'].includes(x.id))) {
      const i = have.findIndex((x) => x.id === ctr.id);
      if (i < 0 || have[i].status !== 'signed' || have[i].updated_at >= '2026-12-14T14:00:00Z') continue;
      have[i] = ctr;
      if (d.timelines[ctr.job_id]) d.timelines[ctr.job_id] = d.timelines[ctr.job_id].filter((e) => e.ref !== ctr.id);
    }
  }
  if (pending.includes('jobs_3021_3025') && !missing.includes('contracts') && !missing.includes('jobs')) {
    const ids = ['job_3021', 'job_3022', 'job_3023', 'job_3024', 'job_3025'];
    for (const j of seed.collections.jobs.filter((x) => ids.includes(x.id))) {
      if (d.collections.jobs.some((x) => x.id === j.id)) continue;
      d.collections.jobs.push(j);
      d.timelines[j.id] = seed.timelines[j.id] || [];
    }
    for (const ctr of seed.collections.contracts.filter((x) => ids.includes(x.job_id))) {
      if (d.collections.contracts.some((x) => x.id === ctr.id || x.contract_number === ctr.contract_number)) continue;
      d.collections.contracts.push(ctr);
    }
    for (const k of ['job', 'ctr', 'ctr_no', 'ms']) d.counters[k] = Math.max(d.counters[k] ?? 0, seed.counters[k]);
  }
  d.backfills = [...(d.backfills || []), ...pending];
  for (const p of oldPos) p.erp_ref = seed.collections.purchase_orders.find((x) => x.id === p.id && x.po_number === p.po_number)?.erp_ref ?? null;
  for (const c of missing) d.collections[c] = seed.collections[c];
  for (const [k, v] of Object.entries(seed.counters)) if (d.counters[k] === undefined) d.counters[k] = v;
}


async function route(ctx) {
  const { req, url } = ctx;
  const method = req.method;
  const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  const q = Object.fromEntries(url.searchParams);
  backfill(db());

  // ---- public
  if (method === 'GET' && url.pathname === '/health') return send(ctx, 200, { ok: true, service: 'qxm-mock', time: nowIso() });
  if (method === 'GET' && (url.pathname === '/openapi.json' || url.pathname === '/openapi.yaml')) {
    const spec = buildOpenApi(baseUrl(req));
    const yaml = url.pathname.endsWith('.yaml');
    const headers = { 'cache-control': 'no-store' };
    if (q.download !== undefined) headers['content-disposition'] = `attachment; filename="qxm-pro-mock-openapi.${yaml ? 'yaml' : 'json'}"`;
    if (!yaml) return send(ctx, 200, spec, headers);
    ctx.rawBody = `# QXM Pro mock sandbox – OpenAPI ${spec.openapi}\n${toYaml(spec)}\n`;
    return send(ctx, 200, undefined, { ...headers, 'content-type': 'application/yaml; charset=utf-8' });
  }
  if (method === 'GET' && url.pathname === '/webhooks.md') {
    ctx.rawBody = buildWebhookDocs(baseUrl(req));
    const headers = { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-store' };
    if (q.download !== undefined) headers['content-disposition'] = 'attachment; filename="qxm-pro-mock-webhooks.md"';
    return send(ctx, 200, undefined, headers);
  }
  if (method === 'POST' && url.pathname === '/oauth/token') {
    ctx.logged = true;
    return send(ctx, 200, handleToken(ctx), { 'cache-control': 'no-store' });
  }

  // ---- mock control plane (for the demo operator, not part of the QXM API)
  if (parts[0] === 'mock' || url.pathname === '/reset') {
    if (method !== 'GET') requireAdmin(req);
    if (method === 'POST' && (url.pathname === '/reset' || parts[1] === 'reset')) {
      const mode = (ctx.body && ctx.body.mode) || q.mode || 'seed';
      if (!['seed', 'empty'].includes(mode)) throw new ApiError(400, 'invalid_parameter', 'mode must be "seed" or "empty"');
      store.replaceDb(db(), buildSeed(mode));
      store.scope().clearLogs = true;
      broadcast('reset', { mode });
      return send(ctx, 200, { ok: true, mode, message: mode === 'empty' ? 'Sandbox wiped (credentials kept)' : 'Sandbox reset to the baseline seed' });
    }
    if (parts[1] === 'info' && method === 'GET') {
      const d = db();
      const admin = isAdmin(req);
      const counts = Object.fromEntries(Object.entries(OBJECTS).map(([k, def]) => [k, { total: d.collections[def.coll].length, from_quickbooks: d.collections[def.coll].filter((r) => r.source === 'quickbooks').length }]));
      return send(ctx, 200, {
        tenant: d.tenants[0], admin, admin_token_configured: !!ADMIN_TOKEN, backend: store.backend,
        credentials: CREDENTIALS,
        base_url: baseUrl(req), token_url: `${baseUrl(req)}/oauth/token`,
        seeded_at: d.seeded_at, seed_mode: d.seed_mode, counts, enums: ENUMS, settings: d.settings,
      });
    }
    if (parts[1] === 'settings') {
      if (method === 'PATCH' || method === 'POST') {
        const b = ctx.body || {}; const s = db().settings;
        if (b.latency_ms !== undefined) s.latency_ms = Math.max(0, Math.min(10000, Number(b.latency_ms) || 0));
        if (b.error_rate !== undefined) s.error_rate = Math.max(0, Math.min(1, Number(b.error_rate) || 0));
        if (b.rate_limit_per_minute !== undefined) s.rate_limit_per_minute = Math.max(0, parseInt(b.rate_limit_per_minute, 10) || 0);
        if (b.force_auth_failure !== undefined) s.force_auth_failure = !!b.force_auth_failure;
        if (b.token_ttl_seconds !== undefined) s.token_ttl_seconds = Math.max(30, parseInt(b.token_ttl_seconds, 10) || 3600);
        broadcast('settings', s);
      }
      return send(ctx, 200, db().settings);
    }
    throw new ApiError(404, 'not_found', `No mock endpoint ${method} ${url.pathname}`);
  }

  // ---- QXM API
  if (parts[0] !== 'api' || parts[1] !== 'v1') {
    throw new ApiError(404, 'not_found', `No route for ${method} ${url.pathname}`);
  }

  ctx.logged = !ctx.console;
  const s = db().settings;
  if (!ctx.console) {
    if (s.latency_ms) await sleep(s.latency_ms);
    if (s.error_rate && Math.random() < s.error_rate) throw new ApiError(503, 'service_unavailable', 'QXM is temporarily unavailable (injected by mock chaos settings). Retry with backoff.');
  }
  const auth = authenticate(ctx);
  ctx.auth = auth;
  const tenantId = auth.tenant_id;

  if (!ctx.console && s.rate_limit_per_minute) {
    const minute = Math.floor(Date.now() / 60000);
    const key = `${tenantId}:${minute}`;
    const n = (rateWindows.get(key) || 0) + 1;
    rateWindows.set(key, n);
    if (n > s.rate_limit_per_minute) throw Object.assign(new ApiError(429, 'rate_limited', `Rate limit of ${s.rate_limit_per_minute} requests/minute exceeded`), { headers: { 'retry-after': String(60 - (Math.floor(Date.now() / 1000) % 60)) } });
  }

  const [, , resource, id, sub, subId] = parts;

  if (resource === 'me' && method === 'GET') {
    const tenant = db().tenants.find((t) => t.id === tenantId);
    return send(ctx, 200, { tenant, subject: auth.subject, auth: auth.via });
  }

  if (resource === 'webhooks') {
    if (method === 'GET' && !id) return send(ctx, 200, { data: db().webhooks.filter((h) => h.tenant_id === tenantId).map(publicView) });
    if (method === 'POST' && !id) {
      const b = ctx.body || {};
      if (!b.url || !/^https?:\/\//.test(b.url)) throw new ApiError(422, 'validation_error', 'url must be an http(s) URL');
      const hook = { id: store.nextId('whk'), tenant_id: tenantId, url: b.url, events: Array.isArray(b.events) && b.events.length ? b.events : ['*'], secret: b.secret || `whsec_${crypto.randomBytes(12).toString('hex')}`, active: true, created_at: nowIso() };
      db().webhooks.push(hook);
      return send(ctx, 201, publicView(hook));
    }
    if (method === 'DELETE' && id) {
      const i = db().webhooks.findIndex((h) => h.tenant_id === tenantId && h.id === id);
      if (i < 0) throw new ApiError(404, 'not_found', `Webhook ${id} not found`);
      db().webhooks.splice(i, 1);
      return send(ctx, 204);
    }
  }

  const def = OBJECTS[resource];
  if (!def) throw new ApiError(404, 'not_found', `Unknown object "${resource}". Available: ${Object.keys(OBJECTS).join(', ')}`);

  // collection routes
  if (!id) {
    if (method === 'GET') return send(ctx, 200, listRecords(resource, tenantId, q));
    if (method === 'POST') {
      const { record, warnings } = writeRecord(tenantId, resource, null, ctx.body);
      return send(ctx, 201, { data: publicView(record), result: 'created', warnings });
    }
    throw new ApiError(405, 'method_not_allowed', `${method} not allowed on /api/v1/${resource}`);
  }

  // bulk upsert: POST /api/v1/{object}/bulk
  if (id === 'bulk' && !sub) {
    if (method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Use POST for bulk');
    const records = Array.isArray(ctx.body) ? ctx.body : ctx.body?.records;
    if (!Array.isArray(records)) throw new ApiError(400, 'invalid_body', 'Send {"records": [...]} or a JSON array');
    if (records.length > 500) throw new ApiError(413, 'payload_too_large', 'Max 500 records per bulk call');
    const results = []; const summary = { created: 0, updated: 0, unchanged: 0, failed: 0 };
    records.forEach((rec, index) => {
      try {
        const ext = rec && rec.external_id !== undefined ? normalizeExternalId(rec.external_id) : undefined;
        const existing = ext ? findByExternal(def.coll, tenantId, ext) : null;
        const out = writeRecord(tenantId, resource, existing, rec, ext ? { externalId: ext } : {});
        summary[out.result] += 1;
        results.push({ index, result: out.result, id: out.record.id, external_id: out.record.external_id, warnings: out.warnings.length ? out.warnings : undefined });
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        summary.failed += 1;
        results.push({ index, result: 'failed', external_id: rec?.external_id ?? null, error: { code: e.code, message: e.message, details: e.details } });
      }
    });
    return send(ctx, summary.failed ? 207 : 200, { object: resource, summary, results });
  }

  // upsert: PUT /api/v1/{object}/external/{qbo_id}
  if (id === 'external' && sub) {
    const ext = normalizeExternalId(decodeURIComponent(sub));
    const existing = findByExternal(def.coll, tenantId, ext);
    if (method === 'GET') {
      if (!existing) throw new ApiError(404, 'not_found', `No ${def.singular} with external_id ${ext}`);
      return send(ctx, 200, { data: publicView(existing) });
    }
    if (method !== 'PUT') throw new ApiError(405, 'method_not_allowed', 'Use PUT to upsert by external id');
    const out = writeRecord(tenantId, resource, existing, ctx.body, { externalId: ext });
    return send(ctx, out.result === 'created' ? 201 : 200, { data: publicView(out.record), result: out.result, warnings: out.warnings }, { 'x-upsert-result': out.result });
  }

  const rec = findById(def.coll, tenantId, id);
  if (!rec) throw new ApiError(404, 'not_found', `${def.singular} ${id} not found`);

  if (sub === 'timeline') {
    if (resource !== 'jobs' || method !== 'GET') throw new ApiError(404, 'not_found', 'Timeline is only available as GET /api/v1/jobs/{id}/timeline');
    return send(ctx, 200, { job_id: rec.id, job_name: rec.job_name, status: rec.status, deposit_paid: rec.deposit_paid, data: db().timelines[rec.id] || [] });
  }
  if (resource === 'contracts' && sub === 'sign') {
    if (method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Use POST to sign a contract');
    if (SIGNED.includes(rec.status)) throw new ApiError(409, 'already_signed', `${rec.contract_number} is already ${rec.status}`);
    if (rec.status === 'cancelled') throw new ApiError(422, 'invalid_state', `${rec.contract_number} is cancelled`);
    const b = ctx.body || {};
    const out = writeRecord(tenantId, resource, rec, { status: 'signed', ...(b.signed_by ? { signed_by: b.signed_by } : {}), ...(b.signed_at ? { signed_at: b.signed_at } : {}) });
    return send(ctx, 200, { data: publicView(out.record), result: 'signed', warnings: out.warnings });
  }
  if (resource === 'contracts' && sub === 'milestones') {
    const action = parts[6];
    if (!subId) {
      if (method !== 'GET') throw new ApiError(405, 'method_not_allowed', 'Milestones are written through the contract (PATCH /api/v1/contracts/{id} with "milestones") or one at a time with PATCH …/milestones/{milestone_id}');
      return send(ctx, 200, { contract_id: rec.id, data: rec.milestones });
    }
    const ms = rec.milestones.find((m) => m.id === subId);
    if (!ms) throw new ApiError(404, 'not_found', `Milestone ${subId} is not on ${rec.contract_number}`);
    if (action === 'complete') {
      if (method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Use POST to complete a milestone');
      const b = ctx.body || {};
      const out = writeRecord(tenantId, resource, rec, {}, { completeMilestone: subId, completedAt: b.completed_at, note: b.note });
      return send(ctx, 200, { data: out.record.milestones.find((m) => m.id === subId), contract: publicView(out.record), result: 'completed' });
    }
    if (action) throw new ApiError(404, 'not_found', `No route for ${method} ${url.pathname}`);
    if (method === 'GET') return send(ctx, 200, { data: ms, contract_id: rec.id });
    if (method === 'PATCH' || method === 'PUT') {
      const b = ctx.body;
      if (!isObj(b)) throw new ApiError(400, 'invalid_body', 'Request body must be a JSON object');
      const { id: _ignore, seq, completed_at, ...patch } = b;
      const list = rec.milestones.map((m) => (m.id === subId ? { ...m, ...patch } : m));
      if ('erp_ref' in patch && patch.status === undefined && ms.status === 'completed' && patch.erp_ref) list.find((m) => m.id === subId).status = 'invoiced';
      const out = writeRecord(tenantId, resource, rec, { milestones: list });
      return send(ctx, 200, { data: out.record.milestones.find((m) => m.id === subId), result: out.result, warnings: out.warnings });
    }
    throw new ApiError(405, 'method_not_allowed', `${method} not allowed`);
  }
  if (sub === 'receive') {
    if (resource !== 'purchase-orders' || method !== 'POST') throw new ApiError(404, 'not_found', 'Receiving is POST /api/v1/purchase-orders/{id}/receive');
    const b = ctx.body || {};
    const out = writeRecord(tenantId, resource, rec, {}, { receive: b.lines ?? 'all', receivedOn: b.received_on });
    return send(ctx, 200, { data: publicView(out.record), result: 'received', receipt: out.record.receipts.at(-1) });
  }
  if (sub) throw new ApiError(404, 'not_found', `No route for ${method} ${url.pathname}`);

  if (method === 'GET') return send(ctx, 200, { data: publicView(rec) });
  if (method === 'PATCH' || method === 'PUT') {
    const out = writeRecord(tenantId, resource, rec, ctx.body);
    return send(ctx, 200, { data: publicView(out.record), result: out.result, warnings: out.warnings });
  }
  if (method === 'DELETE') { deleteRecord(tenantId, resource, rec); return send(ctx, 204); }
  throw new ApiError(405, 'method_not_allowed', `${method} not allowed`);
}


// Mock endpoints that never touch the main document (cheap to poll).
async function routeNoDb(ctx) {
  const { req, url } = ctx;
  const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  if (parts[0] !== 'mock') return false;
  const q = Object.fromEntries(url.searchParams);
  if (parts[1] === 'events' && req.method === 'GET') {
    const since = q.since === undefined ? Infinity : Number(q.since);
    send(ctx, 200, await store.readEvents(Number.isFinite(since) ? since : Infinity), { 'cache-control': 'no-store' });
    return true;
  }
  if (parts[1] === 'logs') {
    if (req.method === 'DELETE') { requireAdmin(req); await store.clearLogs(); send(ctx, 200, { ok: true }); return true; }
    if (req.method !== 'GET') return false;
    if (parts[2]) {
      const hit = (await store.readLogs(300)).find((l) => l.id === parts[2]);
      if (!hit) throw new ApiError(404, 'not_found', `Log ${parts[2]} not found (it may have rotated out)`);
      send(ctx, 200, { data: hit });
      return true;
    }
    const limit = Math.min(parseInt(q.limit || '100', 10) || 100, 300);
    const rows = await store.readLogs(limit);
    send(ctx, 200, { data: q.full ? rows : rows.map(({ request_body, response_body, ...s }) => s) }, { 'cache-control': 'no-store' });
    return true;
  }
  return false;
}

class Rollback extends Error {}

function setError(ctx, err) {
  if (err instanceof store.StoreBusy) err = new ApiError(503, 'busy', 'The sandbox is busy with another write; retry shortly.');
  if (err instanceof ApiError) {
    if (err.oauth) send(ctx, err.status, { error: err.code, error_description: err.message });
    else send(ctx, err.status, { error: { code: err.code, message: err.message, details: err.details ?? null } }, err.headers || {});
    if (ctx.url.pathname.startsWith('/api/v1') && !ctx.console) ctx.logged = true;
  } else {
    console.error(err);
    send(ctx, 500, { error: { code: 'internal_error', message: err.message } });
    ctx.logged = !ctx.console;
  }
}

function logRequest(ctx, sc, started) {
  const { req, url } = ctx;
  let reqBody = truncateBody(ctx.body);
  if (url.pathname === '/oauth/token' && reqBody) reqBody = { ...reqBody, ...(reqBody.password ? { password: '••••' } : {}), ...(reqBody.client_secret ? { client_secret: '••••' } : {}) };
  let resBody = truncateBody(ctx.responseBody);
  if (url.pathname === '/oauth/token' && resBody?.access_token) resBody = { ...resBody, access_token: `${resBody.access_token.slice(0, 14)}…`, ...(resBody.refresh_token ? { refresh_token: '…' } : {}) };
  const e = { id: crypto.randomUUID().slice(0, 8), at: nowIso(), kind: 'api', method: req.method, path: url.pathname, query: url.search || '', status: ctx.status, duration_ms: Date.now() - started, auth: ctx.auth?.via || null, user_agent: req.headers['user-agent'] || null, request_body: reqBody, response_body: resBody, tenant_id: ctx.auth?.tenant_id || null };
  sc.logs.push(e);
  const { request_body, response_body, ...summary } = e;
  sc.events.push({ type: 'log', at: e.at, payload: summary });
}

const API_PATHS = ['/api/', '/oauth/', '/mock/', '/openapi.json', '/openapi.yaml', '/webhooks.md', '/health', '/reset'];

export async function handle(req, res) {
  const started = Date.now();
  const url = new URL(req.url, 'http://localhost');
  const ctx = { req, res, url, console: req.headers['x-qxm-console'] === '1', status: 200, headers: {} };
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'authorization, content-type, x-api-key, x-qxm-console, x-mock-admin-token');
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('access-control-expose-headers', 'x-upsert-result, retry-after');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.method === 'GET' && !API_PATHS.some((p) => url.pathname === p || url.pathname.startsWith(p)) && serveStatic(ctx)) return;

  const sc = { db: null, events: [], logs: [], pending: [], clearLogs: false };
  try {
    if (url.pathname === '/health') { send(ctx, 200, { ok: true, service: 'qxm-mock', storage: store.misconfigured ? 'not_configured' : store.backend, time: nowIso() }); ctx.done = true; }
    else if (store.misconfigured) throw new ApiError(500, 'storage_not_configured', 'No database: add Upstash Redis to this Vercel project (Storage tab), which sets KV_REST_API_URL and KV_REST_API_TOKEN, then redeploy.');
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) ctx.body = await readBody(req);
    if (!ctx.done && !(await routeNoDb(ctx))) {
      const mutating = !['GET', 'HEAD'].includes(req.method);
      await store.withDb(mutating, (d) => store.scopeStore.run(Object.assign(sc, { db: d }), async () => {
        let failed = false;
        try { await route(ctx); } catch (err) { setError(ctx, err); failed = true; }
        await Promise.allSettled(sc.pending);
        if (failed && mutating) throw new Rollback();
      }));
    }
  } catch (err) {
    if (!(err instanceof Rollback)) setError(ctx, err);
  }
  if (ctx.logged) logRequest(ctx, sc, started);
  try {
    if (sc.clearLogs) await store.clearLogs();
    await store.appendLogs(sc.logs);
    await store.appendEvents(sc.events);
  } catch (e) {
    console.error('[store] could not save logs/events:', e.message);
  }
  res.writeHead(ctx.status, { 'content-type': 'application/json; charset=utf-8', ...ctx.headers });
  res.end(ctx.rawBody !== undefined ? ctx.rawBody : ctx.status === 204 || ctx.responseBody === undefined ? '' : JSON.stringify(ctx.responseBody, null, 2));
}
