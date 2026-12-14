// QXM mock sandbox console. Vanilla JS, talks to the same API Refold uses
// (with an X-QXM-Console header so its own calls stay out of the activity log).

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (n === null || n === undefined ? '—' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const fmtDate = (d) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const fmtTime = (d) => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const titleCase = (s) => String(s ?? '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
function ago(iso) {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

const OBJS = ['customers', 'jobs', 'price-book-items', 'suppliers', 'job-invoices', 'job-payments', 'payment-terms', 'tax-codes', 'inventory-types', 'inventory-items', 'purchase-orders', 'contracts'];
const SINGULAR = { customers: 'customer', jobs: 'job', 'price-book-items': 'price book item', suppliers: 'supplier', 'job-invoices': 'invoice', 'job-payments': 'payment', 'payment-terms': 'payment term', 'tax-codes': 'tax code', 'inventory-types': 'inventory type', 'inventory-items': 'inventory item', 'purchase-orders': 'purchase order', contracts: 'contract' };
const PLURAL = { customers: 'customers', jobs: 'jobs', 'price-book-items': 'price book items', suppliers: 'suppliers', 'job-invoices': 'invoices', 'job-payments': 'payments', 'payment-terms': 'payment terms', 'tax-codes': 'tax codes', 'inventory-types': 'inventory types', 'inventory-items': 'inventory items', 'purchase-orders': 'purchase orders', contracts: 'contracts' };
const VIEW_FOR = { 'payment-terms': 'settings-data', 'tax-codes': 'settings-data', 'inventory-types': 'inventory', 'inventory-items': 'inventory' };
const STATUSES = [
  ['quoted', 'Quoted', '#9aa3ab'],
  ['awaiting_deposit', 'Awaiting deposit', '#d48a00'],
  ['ready_to_template', 'Ready to template', '#13807a'],
  ['templated', 'Templated', '#2459c7'],
  ['fabricating', 'Fabricating', '#7a3fb8'],
  ['install_scheduled', 'Install scheduled', '#b4467a'],
  ['complete', 'Complete', '#22a55b'],
];
const STATUS_LABEL = Object.fromEntries(STATUSES.map(([k, l]) => [k, l]));

const state = {
  info: null, data: {}, byId: {}, view: 'overview', src: 'all', q: '',
  logs: [], feed: [], flash: new Set(), hideReads: false, drawer: null, apiCalls: 0, invType: null,
};

// ------------------------------------------------------------------ data

// Admin token (hosted copies only): unlocks credentials, edits, reset and settings. Kept in this browser.
const ADMIN_KEY = 'qxm_mock_admin_token';
const adminHeaders = () => { const t = localStorage.getItem(ADMIN_KEY); return t ? { 'X-Mock-Admin-Token': t } : {}; };

async function adminFetch(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'X-QXM-Console': '1', 'content-type': 'application/json', ...adminHeaders(), ...(opts.headers || {}) } });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) { const msg = body?.error?.message || `HTTP ${res.status}`; toast(esc(msg), 'Error', 'err'); throw new Error(msg); }
  return body;
}

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'X-QXM-Console': '1', 'content-type': 'application/json', ...adminHeaders(), ...(opts.headers || {}) } });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(body?.error?.message || `HTTP ${res.status}`);
  return body;
}

async function loadInfo() { state.info = await (await fetch('/mock/info', { headers: adminHeaders() })).json(); }

async function loadAll() {
  const results = await Promise.all(OBJS.map((o) => api(`/api/v1/${o}?limit=200`)));
  state.byId = {};
  OBJS.forEach((o, i) => {
    state.data[o] = results[i].data;
    for (const r of results[i].data) state.byId[r.id] = { obj: o, r };
  });
}

let refreshTimer;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(async () => {
    await loadAll();
    render();
    if (state.drawer?.type === 'record') openRecord(state.drawer.obj, state.drawer.id, true);
  }, 250);
}

const rec = (id) => state.byId[id]?.r;
const customerName = (id) => rec(id)?.display_name ?? '—';
const jobsFor = (customerId) => (state.data.jobs || []).filter((j) => j.customer_id === customerId);
const invoicesForJob = (jobId) => (state.data['job-invoices'] || []).filter((i) => i.job_id === jobId);
const paymentsForInvoice = (invId) => (state.data['job-payments'] || []).filter((p) => p.job_invoice_id === invId);
const itemsOfType = (typeId) => (state.data['inventory-items'] || []).filter((i) => i.inventory_type_id === typeId);
const posForItem = (itemId) => (state.data['purchase-orders'] || []).filter((p) => p.lines.some((l) => l.inventory_item_id === itemId));
const posForJob = (jobId) => (state.data['purchase-orders'] || []).filter((p) => p.job_id === jobId);
const contractsForJob = (jobId) => (state.data.contracts || []).filter((c) => c.job_id === jobId);
const isSigned = (c) => ['signed', 'complete'].includes(c.status);
const erpBadge = (r, missing = 'Not in QuickBooks') => (r.erp_ref
  ? `<span class="badge qbo" title="${esc(`${r.erp_ref.system} ${r.erp_ref.type || ''} Id ${r.erp_ref.id}${r.erp_ref.doc_number ? ` · doc ${r.erp_ref.doc_number}` : ''} · written back ${new Date(r.erp_ref.synced_at).toLocaleString()}`)}">QB ${esc(r.erp_ref.type || '')} ${esc(r.erp_ref.id)}</span>`
  : missing ? `<span class="badge warn">${esc(missing)}</span>` : '<span class="muted small">—</span>');
const MS_LABEL = { pending: 'Pending', completed: 'Completed · to invoice', invoiced: 'Invoiced' };
function milestoneTable(c) {
  if (!c.milestones?.length) return '<p class="muted small">No milestone schedule</p>';
  return `<table><thead><tr><th>Milestone</th><th class="num">Share</th><th class="num">Amount</th><th>Status</th><th>QuickBooks</th><th></th></tr></thead><tbody>${c.milestones.map((m) => `<tr>
    <td><div class="cell-main">${esc(m.name)}</div>${m.completed_at ? `<div class="cell-sub">done ${fmtDate(m.completed_at)}</div>` : ''}</td>
    <td class="num">${m.pct != null ? `${m.pct}%` : '—'}</td><td class="num">${money(m.amount)}</td>
    <td><span class="badge ${m.status === 'invoiced' ? 'good' : m.status === 'completed' ? 'warn' : ''}">${MS_LABEL[m.status]}</span></td>
    <td>${m.status === 'pending' ? '<span class="muted small">—</span>' : erpBadge(m, 'Invoice not created')}</td>
    <td class="num">${m.status === 'pending' && isSigned(c) ? `<button class="btn sm" data-complete="${c.id}:${m.id}">Complete</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
}
const msProgress = (c) => { const n = c.milestones?.length || 0; const d = (c.milestones || []).filter((m) => m.status !== 'pending').length; return { n, d, pct: n ? (d / n) * 100 : 0 }; };
const isLow = (i) => i.reorder_point > 0 && i.available <= i.reorder_point;
const qtyFmt = (n, unit) => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}${unit && unit !== 'each' ? ` ${unit}${unit === 'slab' && n !== 1 ? 's' : ''}` : ''}`;
const poProgress = (p) => { const q = p.lines.reduce((s, l) => s + l.qty, 0); const r = p.lines.reduce((s, l) => s + Math.min(l.qty, l.qty_received || 0), 0); return { q, r, pct: q ? (r / q) * 100 : 0 }; };
const recLabel = (r) => r.display_name || r.job_name || r.name || (r.invoice_number && `#${r.invoice_number}`) || r.po_number || r.contract_number || (r.amount && money(r.amount)) || r.code || r.id;

function depositInfo(job) {
  const deps = invoicesForJob(job.id).filter((i) => i.invoice_type === 'deposit' && i.status !== 'void');
  if (!deps.length) return null;
  const paid = deps.reduce((s, i) => s + i.amount_paid, 0);
  const required = job.contract_amount > 0 ? job.contract_amount * job.deposit_required_pct / 100 : deps.reduce((s, i) => s + i.total, 0);
  return { paid, required, pct: required ? Math.min(100, (paid / required) * 100) : 0 };
}

// ------------------------------------------------------------------ helpers for rendering

const srcBadge = (r) => (r.source === 'quickbooks'
  ? `<span class="badge qbo" title="QuickBooks ${esc(r.external_id)} · SyncToken ${esc(r.external_sync_token)}">QuickBooks · ${esc(r.external_id)}</span>`
  : '<span class="badge qxm">QXM</span>');
const statusBadge = (s) => {
  const cls = { paid: 'good', partial: 'warn', open: 'info', draft: '', void: 'bad', quoted: '', awaiting_deposit: 'warn', ready_to_template: 'good', complete: 'good', sent: 'info', partially_received: 'warn', received: 'good', cancelled: 'bad', signed: 'good' }[s] ?? 'info';
  return `<span class="badge ${cls}">${esc(STATUS_LABEL[s] ?? titleCase(s))}</span>`;
};
const link = (obj, id, text) => (id ? `<a href="#" data-open="${obj}:${esc(id)}">${esc(text)}</a>` : '—');

function filtered(obj) {
  let rows = state.data[obj] || [];
  if (state.src !== 'all') rows = rows.filter((r) => r.source === state.src);
  if (state.q) {
    const q = state.q.toLowerCase();
    rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q) || (r.customer_id && customerName(r.customer_id).toLowerCase().includes(q)));
  }
  return rows;
}

const COLUMNS = {
  customers: [
    ['Customer', (c) => `<div class="cell-main">${esc(c.display_name)}</div><div class="cell-sub">${esc(c.company_name || '')}</div>`],
    ['Type', (c) => `<span class="badge">${esc(titleCase(c.customer_type))}</span>`],
    ['Contact', (c) => `${esc([c.contact?.first_name, c.contact?.last_name].filter(Boolean).join(' ') || '—')}<div class="cell-sub">${esc(c.contact?.email || '')}</div>`],
    ['City', (c) => esc(c.billing_address?.city || '—')],
    ['Terms', (c) => esc(rec(c.payment_term_id)?.name || '—')],
    ['Jobs', (c) => jobsFor(c.id).length, 'num'],
    ['Source', srcBadge],
    ['Updated', (c) => `<span class="muted small">${ago(c.updated_at)}</span>`],
  ],
  'price-book-items': [
    ['Item', (i) => `<div class="cell-main">${esc(i.name)}</div><div class="cell-sub mono">${esc(i.sku || '')}</div>`],
    ['Category', (i) => `<span class="badge">${esc(titleCase(i.category))}</span>`],
    ['Unit', (i) => esc(i.unit)],
    ['Price', (i) => money(i.unit_price), 'num'],
    ['Cost', (i) => money(i.cost), 'num'],
    ['Margin', (i) => (i.cost != null && i.unit_price ? `${Math.round((1 - i.cost / i.unit_price) * 100)}%` : '—'), 'num'],
    ['Supplier', (i) => (i.preferred_supplier_id ? link('suppliers', i.preferred_supplier_id, rec(i.preferred_supplier_id)?.name) : '—')],
    ['Source', srcBadge],
  ],
  suppliers: [
    ['Supplier', (s) => `<div class="cell-main">${esc(s.name)}</div><div class="cell-sub">${esc(s.contact?.email || '')}</div>`],
    ['Phone', (s) => esc(s.contact?.phone || '—')],
    ['City', (s) => esc(s.address?.city || '—')],
    ['Account #', (s) => `<span class="mono">${esc(s.account_number || '—')}</span>`],
    ['Terms', (s) => esc(rec(s.payment_term_id)?.name || '—')],
    ['Source', srcBadge],
  ],
  'job-invoices': [
    ['Invoice', (i) => `<div class="cell-main">#${esc(i.invoice_number)}</div><div class="cell-sub">${fmtDate(i.issue_date)}</div>`],
    ['Job', (i) => `${link('jobs', i.job_id, rec(i.job_id)?.job_name)}<div class="cell-sub">${esc(customerName(i.customer_id))}</div>`],
    ['Type', (i) => `<span class="badge ${i.invoice_type === 'deposit' ? 'warn' : ''}">${esc(titleCase(i.invoice_type))}</span>`],
    ['Status', (i) => statusBadge(i.status)],
    ['Total', (i) => money(i.total), 'num'],
    ['Paid', (i) => money(i.amount_paid), 'num'],
    ['Balance', (i) => money(i.balance_due), 'num'],
    ['Due', (i) => fmtDate(i.due_date)],
    ['Source', srcBadge],
  ],
  'job-payments': [
    ['Paid on', (p) => fmtDate(p.paid_on)],
    ['Amount', (p) => `<strong>${money(p.amount)}</strong>`, 'num'],
    ['Method', (p) => esc(titleCase(p.method))],
    ['Reference', (p) => `<span class="mono">${esc(p.reference || '—')}</span>`],
    ['Invoice', (p) => link('job-invoices', p.job_invoice_id, `#${rec(p.job_invoice_id)?.invoice_number ?? '?'}`)],
    ['Job', (p) => link('jobs', p.job_id, rec(p.job_id)?.job_name)],
    ['Source', srcBadge],
  ],
  'payment-terms': [
    ['Term', (t) => `<div class="cell-main">${esc(t.name)}</div>`],
    ['Due in', (t) => `${t.due_days} days`, 'num'],
    ['Early-pay discount', (t) => (t.discount_pct ? `${t.discount_pct}% if paid in ${t.discount_days} days` : '—')],
    ['Source', srcBadge],
  ],
  'inventory-items': [
    ['Item', (i) => `<div class="cell-main">${esc(i.name)}</div><div class="cell-sub mono">${esc(i.sku || '')}</div>`],
    ['Type', (i) => `<span class="badge">${esc(rec(i.inventory_type_id)?.name || '—')}</span>`],
    ['Location', (i) => `<span class="small">${esc(i.location || '—')}</span>`],
    ['On hand', (i) => qtyFmt(i.on_hand, i.unit), 'num'],
    ['Committed', (i) => (i.committed ? qtyFmt(i.committed) : '<span class="muted">0</span>'), 'num'],
    ['Available', (i) => `${isLow(i) ? '<span class="badge warn" title="At or below the reorder point">Low</span> ' : ''}<strong>${qtyFmt(i.available)}</strong>`, 'num'],
    ['On order', (i) => (i.on_order ? `<span class="badge info">${qtyFmt(i.on_order)}</span>` : '<span class="muted">—</span>'), 'num'],
    ['Unit cost', (i) => (i.unit_cost ? money(i.unit_cost) : '<span class="muted">—</span>'), 'num'],
    ['Stock value', (i) => (i.unit_cost ? money(i.unit_cost * i.on_hand) : '<span class="muted">—</span>'), 'num'],
    ['Source', srcBadge],
  ],
  'inventory-types': [
    ['Type', (t) => `<div class="cell-main">${esc(t.name)}</div><div class="cell-sub mono">${esc(t.code)}</div>`],
    ['Tracking', (t) => esc(t.tracking === 'slab' ? 'Per slab' : 'Quantity')],
    ['Unit', (t) => esc(t.unit)],
    ['Items', (t) => itemsOfType(t.id).length, 'num'],
    ['Source', srcBadge],
  ],
  'purchase-orders': [
    ['PO', (p) => `<div class="cell-main">${esc(p.po_number)}</div><div class="cell-sub">${fmtDate(p.order_date)}</div>`],
    ['Supplier', (p) => link('suppliers', p.supplier_id, rec(p.supplier_id)?.name)],
    ['For', (p) => (p.job_id ? link('jobs', p.job_id, rec(p.job_id)?.job_name) : '<span class="muted">Stock</span>')],
    ['Status', (p) => statusBadge(p.status)],
    ['Received', (p) => { const g = poProgress(p); return `<div class="progress ${g.pct >= 100 ? 'done' : ''}" style="min-width:90px"><span style="width:${g.pct}%"></span></div><div class="cell-sub">${qtyFmt(g.r)} of ${qtyFmt(g.q)}</div>`; }],
    ['Expected', (p) => (p.status === 'received' ? `<span class="muted small">got ${fmtDate(p.received_date)}</span>` : fmtDate(p.expected_date))],
    ['Total', (p) => money(p.total), 'num'],
    ['QuickBooks', (p) => (p.status === 'draft' || p.status === 'cancelled' ? erpBadge(p, '') : erpBadge(p, 'Not pushed'))],
  ],
  contracts: [
    ['Contract', (c) => `<div class="cell-main">${esc(c.contract_number)}</div><div class="cell-sub">${c.signed_at ? `signed ${fmtDate(c.signed_at)}` : fmtDate(c.created_at)}</div>`],
    ['Job', (c) => `${link('jobs', c.job_id, rec(c.job_id)?.job_name)}<div class="cell-sub">${esc(customerName(c.customer_id))}</div>`],
    ['Status', (c) => statusBadge(c.status)],
    ['Milestones', (c) => { const g = msProgress(c); const toInv = (c.milestones || []).filter((m) => m.status === 'completed').length; return `<div class="progress ${g.pct >= 100 ? 'done' : ''}" style="min-width:90px"><span style="width:${g.pct}%"></span></div><div class="cell-sub">${g.d} of ${g.n} done${toInv ? ` · <span class="badge warn">${toInv} to invoice</span>` : ''}</div>`; }],
    ['Total', (c) => money(c.total), 'num'],
    ['QuickBooks', (c) => (isSigned(c) ? erpBadge(c, 'Not pushed') : erpBadge(c, ''))],
  ],
  'tax-codes': [
    ['Code', (t) => `<span class="mono">${esc(t.code)}</span>`],
    ['Name', (t) => esc(t.name)],
    ['Rate', (t) => `${t.rate_pct}%`, 'num'],
    ['Taxable', (t) => (t.taxable ? 'Yes' : 'No')],
    ['Source', srcBadge],
  ],
};

function table(obj, rows, { compact = false } = {}) {
  const cols = COLUMNS[obj];
  if (!rows.length) return `<div class="empty">No ${PLURAL[obj]}${state.src !== 'all' || state.q ? ' match the filter' : ' yet'}.</div>`;
  return `<div class="table-wrap"><table><thead><tr>${cols.map(([h, , cls]) => `<th class="${cls || ''}">${h}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((r) => `<tr class="row ${state.flash.has(r.id) ? 'flash' : ''}" data-open="${obj}:${r.id}">${cols.map(([, fn, cls]) => `<td class="${cls || ''}">${fn(r)}</td>`).join('')}</tr>`).join('')}
  </tbody></table></div>${compact ? '' : ''}`;
}

// ------------------------------------------------------------------ views

const VIEWS = {
  overview: { title: 'Overview', sub: 'What the QuickBooks sync has brought into QXM, live', filters: false, render: renderOverview },
  contracts: { title: 'Contracts', sub: 'Signed contracts and milestone schedules. Signing and completing milestones trigger the QuickBooks workflows.', render: renderContracts },
  jobs: { title: 'Jobs board', sub: 'Production pipeline. Jobs move to Ready to template when their deposit clears.', render: renderBoard },
  customers: { title: 'Customers', sub: 'Builders, homeowners, designers and dealers', render: () => panelTable('customers') },
  'job-invoices': { title: 'Invoices', sub: 'Deposit, progress and final invoices per job', render: () => panelTable('job-invoices') },
  'job-payments': { title: 'Payments', sub: 'Payments applied to job invoices', render: () => panelTable('job-payments') },
  'price-book-items': { title: 'Price book', sub: 'Materials, fabrication, edges, cutouts and install', render: () => panelTable('price-book-items') },
  suppliers: { title: 'Suppliers', sub: 'Slab yards and fixture suppliers', render: () => panelTable('suppliers') },
  inventory: { title: 'Inventory', sub: 'Stock by inventory type: slabs, remnants, sinks, fixtures, supplies and tooling', render: renderInventory },
  'purchase-orders': { title: 'Purchase orders', sub: 'Orders to suppliers. Receiving a PO adds the stock to inventory.', render: renderPurchaseOrders },
  'settings-data': { title: 'Terms & tax', sub: 'Payment terms and sales tax codes', render: () => `<div class="grid">${panel('Payment terms', table('payment-terms', filtered('payment-terms')))}${panel('Tax codes', table('tax-codes', filtered('tax-codes')))}</div>` },
  activity: { title: 'API activity', sub: 'Every call made to this sandbox by Refold (or any other client)', filters: 'search', render: renderActivity },
  developer: { title: 'Developer', sub: 'Credentials, test controls and the API reference', filters: false, render: renderDeveloper },
};

const panel = (title, body, right = '') => `<div class="panel"><div class="panel-head"><h3>${title}</h3>${right}</div>${body}</div>`;
const panelTable = (obj) => panel(`${filtered(obj).length} ${PLURAL[obj]}`, table(obj, filtered(obj)));

function renderInventory() {
  const types = state.data['inventory-types'] || [];
  const allItems = state.data['inventory-items'] || [];
  const sel = types.find((t) => t.id === state.invType) || null;
  const card = (id, name, items, sub) => {
    const value = items.reduce((s, i) => s + (i.unit_cost || 0) * i.on_hand, 0);
    const low = items.filter(isLow).length;
    return `<div class="panel kpi type-card ${(sel?.id ?? null) === id ? 'on' : ''}" data-inv-type="${id ?? ''}">
      <div class="label">${esc(name)}</div><div class="value">${items.length}</div>
      <div class="foot">${money(value)}${low ? ` · <span class="badge warn">${low} low</span>` : ''}</div>${sub ? `<div class="foot muted">${esc(sub)}</div>` : ''}</div>`;
  };
  const order = Object.fromEntries(types.map((t, n) => [t.id, n]));
  const rows = filtered('inventory-items').filter((i) => !sel || i.inventory_type_id === sel.id)
    .sort((a, b) => (order[a.inventory_type_id] ?? 99) - (order[b.inventory_type_id] ?? 99) || String(a.sku).localeCompare(String(b.sku)));
  const right = sel ? `<span class="row-flex" style="gap:8px"><a href="#" data-open="inventory-types:${sel.id}" class="small">Type details</a><a href="#" data-inv-type="" class="small">Show all</a></span>` : '<span class="muted small">Pick a type above to filter</span>';
  return `<div class="grid inv-types">${card(null, 'All inventory', allItems, `${types.length} types`)}${types.map((t) => card(t.id, t.name, itemsOfType(t.id), t.tracking === 'slab' ? 'Tracked per slab' : 'Counted stock')).join('')}</div>
    <div style="margin-top:16px">${panel(`${rows.length} ${sel ? esc(sel.name.toLowerCase()) : 'items'}`, table('inventory-items', rows), right)}</div>
    <div style="margin-top:16px">${panel('Inventory types', table('inventory-types', filtered('inventory-types')))}</div>`;
}

function renderContracts() {
  const all = state.data.contracts || [];
  const rows = [...filtered('contracts')].sort((a, b) => b.contract_number.localeCompare(a.contract_number));
  const awaitingSig = all.filter((c) => c.status === 'sent');
  const notPushed = all.filter((c) => isSigned(c) && !c.erp_ref);
  const toInvoice = all.flatMap((c) => (c.milestones || []).filter((m) => m.status === 'completed'));
  const signedValue = all.filter(isSigned).reduce((s, c) => s + c.total, 0);
  const kpi = (label, value, foot) => `<div class="panel kpi"><div class="label">${label}</div><div class="value">${value}</div><div class="foot">${foot}</div></div>`;
  return `<div class="grid kpis">
      ${kpi('Signed contract value', money(signedValue), `${all.filter(isSigned).length} signed contracts`)}
      ${kpi('Awaiting signature', awaitingSig.length, awaitingSig.length ? awaitingSig.map((c) => esc(c.contract_number)).join(', ') : 'None out for signature')}
      ${kpi('Signed, not in QuickBooks', notPushed.length, notPushed.length ? 'Waiting for contract.signed sync' : 'All pushed')}
      ${kpi('Milestones to invoice', toInvoice.length, toInvoice.length ? `${money(toInvoice.reduce((s, m) => s + m.amount, 0))} completed, no QB invoice yet` : 'Nothing waiting')}
    </div>
    <div style="margin-top:16px">${panel(`${rows.length} contracts`, table('contracts', rows))}</div>`;
}

function renderPurchaseOrders() {
  const pos = filtered('purchase-orders');
  const open = pos.filter((p) => ['sent', 'partially_received'].includes(p.status));
  const openValue = open.reduce((s, p) => s + p.lines.reduce((a, l) => a + Math.max(0, l.qty - (l.qty_received || 0)) * l.rate, 0), 0);
  const late = open.filter((p) => p.expected_date && p.expected_date < new Date().toISOString().slice(0, 10));
  const low = (state.data['inventory-items'] || []).filter(isLow);
  const kpi = (label, value, foot) => `<div class="panel kpi"><div class="label">${label}</div><div class="value">${value}</div><div class="foot">${foot}</div></div>`;
  return `<div class="grid kpis">
      ${kpi('Open purchase orders', open.length, `${money(openValue)} still to arrive`)}
      ${kpi('Overdue', late.length, late.length ? late.map((p) => esc(p.po_number)).join(', ') : 'Nothing late')}
      ${kpi('Drafts', pos.filter((p) => p.status === 'draft').length, 'Not sent to the supplier yet')}
      ${kpi('Items below reorder point', low.length, low.length ? `<a href="#" data-view-link="inventory">See inventory</a>` : 'Stock is healthy')}
    </div>
    <div style="margin-top:16px">${panel(`${pos.length} purchase orders`, table('purchase-orders', [...pos].sort((a, b) => b.po_number.localeCompare(a.po_number))))}</div>`;
}

function renderOverview() {
  const all = OBJS.flatMap((o) => state.data[o] || []);
  const fromQbo = all.filter((r) => r.source === 'quickbooks');
  const lastSync = fromQbo.map((r) => r.updated_at).sort().at(-1);
  const jobs = state.data.jobs || [];
  const awaiting = jobs.filter((j) => j.status === 'awaiting_deposit');
  const ready = jobs.filter((j) => j.status === 'ready_to_template');
  const openInv = (state.data['job-invoices'] || []).filter((i) => ['open', 'partial'].includes(i.status));
  const ar = openInv.reduce((s, i) => s + i.balance_due, 0);
  const awaitingAmt = awaiting.reduce((s, j) => { const d = depositInfo(j); return s + (d ? Math.max(0, d.required - d.paid) : 0); }, 0);

  const kpi = (label, value, foot) => `<div class="panel kpi"><div class="label">${label}</div><div class="value">${value}</div><div class="foot">${foot}</div></div>`;
  const counts = OBJS.map((o) => {
    const rows = state.data[o] || [];
    const q = rows.filter((r) => r.source === 'quickbooks').length;
    return `<tr class="row" data-view-link="${VIEW_FOR[o] || o}"><td>${titleCase(PLURAL[o])}</td><td class="num">${rows.length}</td><td class="num">${q ? `<span class="badge qbo">${q}</span>` : '<span class="muted">0</span>'}</td></tr>`;
  }).join('');
  const recentCalls = state.logs.filter((l) => l.kind === 'api').slice(0, 8);

  return `
    <div class="grid kpis">
      ${kpi('Records synced from QuickBooks', fromQbo.length, lastSync ? `Last change ${ago(lastSync)}` : 'No sync yet')}
      ${kpi('Jobs awaiting deposit', awaiting.length, awaiting.length ? `${money(awaitingAmt)} still to collect` : 'None waiting')}
      ${kpi('Ready to template', ready.length, 'Deposit cleared, schedule templating')}
      ${kpi('Open receivables', money(ar), `${openInv.length} open invoice${openInv.length === 1 ? '' : 's'}`)}
    </div>
    <div class="grid two" style="margin-top:16px">
      ${panel('Live sync feed', state.feed.length ? `<ul class="feed">${state.feed.slice(0, 40).map(feedItem).join('')}</ul>` : '<div class="empty">Waiting for the first sync…<br><span class="small">Run the Refold workflow or <span class="mono">npm run sync</span></span></div>', '<span class="muted small">newest first</span>')}
      <div class="grid">
        ${panel('Data in QXM', `<table><thead><tr><th>Object</th><th class="num">Total</th><th class="num">From QBO</th></tr></thead><tbody>${counts}</tbody></table>`)}
        ${panel('Recent API calls', recentCalls.length ? `<table><tbody>${recentCalls.map(logRow).join('')}</tbody></table>` : '<div class="empty">No calls yet</div>', '<a href="#" data-view-link="activity" class="small">View all</a>')}
      </div>
    </div>`;
}

function feedItem(f) {
  const icon = { created: '+', updated: '↻', deleted: '−', rule: '★' }[f.kind] || '•';
  return `<li class="${f.isNew ? 'new' : ''}"><span class="ic ${f.kind}">${icon}</span><div class="what">${f.html}</div><span class="when" data-ago="${f.at}">${ago(f.at)}</span></li>`;
}

function renderBoard() {
  const jobs = filtered('jobs');
  return `<div class="board">${STATUSES.map(([key, label, color]) => {
    const list = jobs.filter((j) => j.status === key);
    return `<div class="col"><div class="col-head"><div style="flex:1">${label}<span class="bar" style="background:${color}"></span></div><span class="pill" style="margin-left:8px">${list.length}</span></div>
      ${list.map(jobCard).join('') || '<div class="muted small" style="padding:6px 4px">—</div>'}</div>`;
  }).join('')}</div>`;
}

function jobCard(j) {
  const d = depositInfo(j);
  const dep = d
    ? `<div class="progress ${j.deposit_paid ? 'done' : ''}"><span style="width:${d.pct}%"></span></div><div class="s">Deposit ${money(d.paid)} of ${money(d.required)}${j.deposit_paid ? ' ✓' : ''}</div>`
    : `<div class="s">${j.deposit_paid ? 'Deposit paid ✓' : 'No deposit invoice yet'}</div>`;
  return `<div class="card ${state.flash.has(j.id) ? 'flash' : ''}" data-open="jobs:${j.id}">
    <div class="t">${esc(j.job_name)}</div>
    <div class="s">${esc(customerName(j.customer_id))} · ${esc(j.site_address?.city || '')}</div>
    ${dep}
    <div class="meta">${j.source === 'quickbooks' ? `<span class="badge qbo">${esc(j.external_id)}</span>` : '<span class="badge qxm">QXM</span>'}<span class="muted small">${ago(j.updated_at)}</span></div>
  </div>`;
}

function logRow(l) {
  const sc = l.status >= 500 || !l.status ? 'err' : l.status >= 400 ? 'warn' : 'ok';
  return `<tr class="row" data-log="${l.id}"><td class="muted small" style="width:96px;white-space:nowrap">${fmtTime(l.at)}</td><td style="width:64px"><span class="method ${l.method}">${l.method}</span></td>
    <td class="mono" style="word-break:break-all">${esc(l.kind === 'webhook' ? `webhook → ${l.path}` : l.path + (l.query || ''))}</td>
    <td class="num"><span class="status-code ${sc}">${l.status || 'ERR'}</span></td><td class="num muted small">${l.duration_ms}ms</td></tr>`;
}

function renderActivity() {
  let rows = state.logs;
  if (state.hideReads) rows = rows.filter((l) => l.method !== 'GET');
  if (state.q) rows = rows.filter((l) => JSON.stringify(l).toLowerCase().includes(state.q.toLowerCase()));
  const right = `<div class="row-flex"><label class="switch small"><input type="checkbox" id="hide-reads" ${state.hideReads ? 'checked' : ''}> Writes only</label><button class="btn sm" id="clear-logs">Clear</button></div>`;
  return panel(`${rows.length} calls`, rows.length ? `<div class="table-wrap"><table><thead><tr><th>Time</th><th>Method</th><th>Path</th><th class="num">Status</th><th class="num">Duration</th></tr></thead><tbody>${rows.slice(0, 300).map(logRow).join('')}</tbody></table></div>` : '<div class="empty">No API calls yet. Calls from Refold show up here in real time.</div>', right);
}

function renderDeveloper() {
  const i = state.info; const s = i.settings;
  const c = i.credentials || { client_id: '(locked)', client_secret: '(locked)', username: '(locked)', password: '(locked)', api_key: '(locked)' };
  const unlock = i.admin
    ? (localStorage.getItem(ADMIN_KEY) ? '<p class="small muted" style="margin:12px 0 0">Admin unlocked in this browser. <a href="#" id="admin-lock">Lock</a></p>' : '')
    : `<div class="row-flex" style="margin-top:12px"><input type="password" id="admin-token" placeholder="Sandbox admin token" style="flex:1;padding:6px 8px;border-radius:6px;border:1px solid var(--line)"><button class="btn primary" id="admin-unlock">Unlock</button></div>
       <p class="small muted" style="margin:6px 0 0">On a hosted copy, reset, failure simulation and edits need the admin token. Credentials and data views stay open.</p>`;
  const cred = (label, value) => `<div class="muted small">${label}</div><code>${esc(value)}</code><button class="btn sm" data-copy="${esc(value)}">Copy</button>`;
  const curl = `curl -s -X POST ${i.base_url}/oauth/token \\\n  -d grant_type=client_credentials \\\n  -d client_id=${c.client_id} \\\n  -d client_secret=${c.client_secret}\n\ncurl -s ${i.base_url}/api/v1/jobs?updated_since=2026-01-01T00:00:00Z \\\n  -H "Authorization: Bearer <access_token>"`;
  return `
  <div class="grid two">
    <div class="grid">
      ${panel('Connection details', `<div class="panel-body"><div class="cred">
        ${cred('Base URL', i.base_url)}
        ${cred('Token URL', i.token_url)}
        ${cred('Client ID', c.client_id)}
        ${cred('Client secret', c.client_secret)}
        ${cred('Username (password grant)', c.username)}
        ${cred('Password (password grant)', c.password)}
        ${cred('API key (X-API-Key)', c.api_key)}
        ${cred('Identity endpoint', `${i.base_url}/api/v1/me  →  tenant.id`)}
      </div>
      <p class="small muted" style="margin:12px 0 0">Sandbox-only credentials for a fictional tenant.</p>
      <div class="row-flex" style="margin-top:12px;gap:8px;align-items:center"><span class="small" style="font-weight:600">API spec (OpenAPI 3)</span><a class="btn sm" href="/openapi.json?download=1" download>Download JSON</a><a class="btn sm" href="/openapi.yaml?download=1" download>Download YAML</a></div>
      <div class="row-flex" style="margin-top:8px;gap:8px;align-items:center"><span class="small" style="font-weight:600">Webhook guide</span><a class="btn sm" href="/webhooks.md" target="_blank">View</a><a class="btn sm" href="/webhooks.md?download=1" download>Download Markdown</a></div>${unlock}</div>`)}
      ${panel('Try it', `<div class="panel-body"><pre class="json">${esc(curl)}</pre></div>`)}
      ${panel('API reference', `<div class="panel-body" id="endpoints"><span class="muted">Loading…</span></div>`, `<span class="row-flex" style="gap:6px"><a href="/openapi.json" target="_blank" class="small">View</a><a class="btn sm" href="/openapi.json?download=1" download>Download JSON</a><a class="btn sm" href="/openapi.yaml?download=1" download>Download YAML</a></span>`)}
    </div>
    <div class="grid" style="align-content:start">
      ${panel('Failure simulation', `<div class="panel-body grid" style="gap:12px">
        <div class="row-flex">
          <div class="field" style="flex:1"><label>Added latency (ms)</label><input type="number" id="s-latency" min="0" max="10000" value="${s.latency_ms}"></div>
          <div class="field" style="flex:1"><label>Random 503 errors (%)</label><input type="number" id="s-error" min="0" max="100" value="${Math.round(s.error_rate * 100)}"></div>
        </div>
        <div class="row-flex">
          <div class="field" style="flex:1"><label>Rate limit (req/min, 0 = off)</label><input type="number" id="s-rate" min="0" value="${s.rate_limit_per_minute}"></div>
          <div class="field" style="flex:1"><label>Token lifetime (seconds)</label><input type="number" id="s-ttl" min="30" value="${s.token_ttl_seconds}"></div>
        </div>
        <label class="switch"><input type="checkbox" id="s-auth" ${s.force_auth_failure ? 'checked' : ''}> Reject all logins ("username/password couple is invalid")</label>
        <div class="row-flex"><button class="btn primary" id="save-settings">Save</button><span class="muted small">Affects API clients only, not this console.</span></div>
      </div>`)}
      ${panel('Reset the sandbox', `<div class="panel-body grid" style="gap:10px">
        <p class="small" style="margin:0">Put the mock back to a clean state between rehearsals and the live demo. Credentials stay the same, so the Refold connection keeps working.</p>
        <div class="row-flex">
          <button class="btn danger" data-reset="seed">Reset to baseline</button>
          <button class="btn danger" data-reset="empty">Wipe all data</button>
        </div>
        <p class="small muted" style="margin:0">Baseline = a few months of QXM-native history (10 customers, 12 jobs across every stage, 8 contracts with milestone schedules, 22 inventory items in 6 types, 7 purchase orders), nothing from QuickBooks. Click twice to confirm.</p>
      </div>`)}
      ${panel('Webhooks', `<div class="panel-body" id="webhooks"><span class="muted">Loading…</span></div>`)}
    </div>
  </div>`;
}

async function hydrateDeveloper() {
  const spec = await (await fetch('/openapi.json')).json();
  const rows = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).filter((m) => m !== 'parameters').map((m) => `<div class="endpoint"><span><span class="method ${m.toUpperCase()}">${m.toUpperCase()}</span></span><div><span class="mono">${esc(p)}</span><div class="small muted">${esc(ops[m].summary || '')}</div></div></div>`));
  const ep = $('#endpoints'); if (ep) ep.innerHTML = rows.join('');
  const hooks = await api('/api/v1/webhooks');
  const wh = $('#webhooks'); if (!wh) return;
  wh.innerHTML = `${hooks.data.length ? hooks.data.map((h) => `<div class="endpoint" style="grid-template-columns:1fr auto"><div><span class="mono">${esc(h.url)}</span><div class="small muted">${esc(h.events.join(', '))} · secret <span class="mono">${esc(h.secret)}</span></div></div><button class="btn sm danger" data-del-hook="${h.id}">Remove</button></div>`).join('') : '<p class="small muted" style="margin-top:0">No subscriptions. QXM can push contract.signed, milestone.completed, purchase_order.created and purchase_order.received (and more) to Refold. <a href="/webhooks.md" target="_blank">Payloads and signing</a>.</p>'}
    <div class="row-flex" style="margin-top:10px"><input type="url" id="hook-url" placeholder="https://hooks.refold.ai/…" style="flex:1;padding:7px 9px;border:1px solid var(--line);border-radius:8px"><input type="text" id="hook-events" placeholder="events (default *)" style="width:170px;padding:7px 9px;border:1px solid var(--line);border-radius:8px"><button class="btn" id="add-hook">Add</button></div>`;
}

// ------------------------------------------------------------------ drawer

function openDrawer(kicker, title, html) {
  $('#drawer-kicker').innerHTML = kicker; $('#drawer-title').textContent = title; $('#drawer-body').innerHTML = html;
  $('#drawer').classList.add('open'); $('#drawer-backdrop').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false');
}
function closeDrawer() {
  state.drawer = null;
  $('#drawer').classList.remove('open'); $('#drawer-backdrop').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true');
}

function kv(pairs) {
  return `<dl class="kv">${pairs.filter(([, v]) => v !== undefined).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v === null || v === '' ? '<span class="muted">—</span>' : v}</dd>`).join('')}</dl>`;
}
const addrHtml = (a) => (a ? esc([a.line1, a.line2, [a.city, a.state].filter(Boolean).join(', '), a.zip].filter(Boolean).join(' · ')) : null);

async function openRecord(obj, id, silent = false) {
  const r = rec(id);
  if (!r) return;
  const bodyScroll = silent ? $('#drawer-body').scrollTop : 0;
  state.drawer = { type: 'record', obj, id };
  const sync = kv([
    ['Source', srcBadge(r)],
    ['QXM id', `<span class="mono">${esc(r.id)}</span>`],
    ['external_id', r.external_id ? `<span class="mono">${esc(r.external_id)}</span>` : null],
    ['external_sync_token', r.external_sync_token ? `<span class="mono">${esc(r.external_sync_token)}</span>` : null],
    ['Created', fmtDate(r.created_at)],
    ['Updated', `${fmtDate(r.updated_at)} <span class="muted small">(${ago(r.updated_at)})</span>`],
  ]);
  let main = ''; let title = r.id; let extra = '';

  if (obj === 'jobs') {
    title = r.job_name;
    const d = depositInfo(r);
    const statusSel = `<select id="job-status" data-id="${r.id}" style="padding:4px 6px;border-radius:6px;border:1px solid var(--line)">${STATUSES.map(([k, l]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    main = kv([
      ['Status', statusSel],
      ['Customer', link('customers', r.customer_id, customerName(r.customer_id))],
      ['Site address', addrHtml(r.site_address)],
      ['Contract amount', r.contract_amount ? money(r.contract_amount) : null],
      ['Deposit required', `${r.deposit_required_pct}%${r.contract_amount ? ` = ${money(r.contract_amount * r.deposit_required_pct / 100)}` : ' of the deposit invoice'}`],
      ['Deposit paid', r.deposit_paid ? '<span class="badge good">Yes</span>' : `<span class="badge warn">No</span>${d ? ` <span class="small muted">${money(d.paid)} of ${money(d.required)}</span>` : ''}`],
      ['Template date', fmtDate(r.template_date)],
      ['Notes', r.notes ? esc(r.notes) : null],
    ]);
    const inv = invoicesForJob(r.id);
    extra += `<div class="section-title">Invoices</div>${inv.length ? `<table><tbody>${inv.map((i) => `<tr class="row" data-open="job-invoices:${i.id}"><td>#${esc(i.invoice_number)}</td><td><span class="badge">${esc(titleCase(i.invoice_type))}</span></td><td>${statusBadge(i.status)}</td><td class="num">${money(i.total)}</td><td class="num muted">paid ${money(i.amount_paid)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small">No invoices</p>'}`;
    for (const c of contractsForJob(r.id)) extra += `<div class="section-title">Contract <a href="#" data-open="contracts:${c.id}" style="text-transform:none;letter-spacing:0">${esc(c.contract_number)}</a> · ${statusBadge(c.status)} ${erpBadge(c, isSigned(c) ? 'Not pushed' : '')}</div>${milestoneTable(c)}`;
    const jobPos = posForJob(r.id);
    if (jobPos.length) extra += `<div class="section-title">Purchase orders</div><table><tbody>${jobPos.map((p) => `<tr class="row" data-open="purchase-orders:${p.id}"><td>${esc(p.po_number)}</td><td>${esc(rec(p.supplier_id)?.name || '')}</td><td>${statusBadge(p.status)}</td><td class="num">${money(p.total)}</td></tr>`).join('')}</tbody></table>`;
    extra += '<div class="section-title">Timeline <span class="mono" style="text-transform:none;letter-spacing:0">GET /api/v1/jobs/' + esc(r.id) + '/timeline</span></div><div id="tl"><span class="muted small">Loading…</span></div>';
  } else if (obj === 'job-invoices') {
    title = `Invoice #${r.invoice_number}`;
    main = kv([
      ['Status', statusBadge(r.status)], ['Type', `<span class="badge">${esc(titleCase(r.invoice_type))}</span>`],
      ['Job', link('jobs', r.job_id, rec(r.job_id)?.job_name)], ['Customer', link('customers', r.customer_id, customerName(r.customer_id))],
      ['Issued', fmtDate(r.issue_date)], ['Due', fmtDate(r.due_date)], ['Terms', esc(rec(r.payment_term_id)?.name || '—')],
      ['Tax code', r.tax_code_id ? esc(`${rec(r.tax_code_id)?.name} (${rec(r.tax_code_id)?.rate_pct}%)`) : null],
      ['Subtotal', money(r.subtotal)], ['Tax', money(r.tax_total)], ['Total', `<strong>${money(r.total)}</strong>`],
      ['Paid', money(r.amount_paid)], ['Balance due', `<strong>${money(r.balance_due)}</strong>`], ['Memo', r.memo ? esc(r.memo) : null],
    ]);
    extra += `<div class="section-title">Lines</div><table><thead><tr><th>#</th><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead><tbody>${r.lines.map((l) => `<tr><td>${l.line_no}</td><td>${esc(l.description)}${l.price_book_item_id ? `<div class="cell-sub">${link('price-book-items', l.price_book_item_id, rec(l.price_book_item_id)?.sku || l.price_book_item_id)}</div>` : ''}</td><td class="num">${l.qty} ${esc(l.unit)}</td><td class="num">${money(l.rate)}</td><td class="num">${money(l.amount)}</td></tr>`).join('')}</tbody></table>`;
    const pays = paymentsForInvoice(r.id);
    extra += `<div class="section-title">Payments</div>${pays.length ? `<table><tbody>${pays.map((p) => `<tr class="row" data-open="job-payments:${p.id}"><td>${fmtDate(p.paid_on)}</td><td>${esc(titleCase(p.method))}</td><td class="mono">${esc(p.reference || '')}</td><td class="num">${money(p.amount)}</td><td>${srcBadge(p)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small">No payments yet</p>'}`;
  } else if (obj === 'purchase-orders') {
    title = `Purchase order ${r.po_number}`;
    const g = poProgress(r);
    const canReceive = !['cancelled', 'received'].includes(r.status) && g.r < g.q;
    main = kv([
      ['Status', statusBadge(r.status)],
      ['Supplier', link('suppliers', r.supplier_id, rec(r.supplier_id)?.name)],
      ['For', r.job_id ? link('jobs', r.job_id, rec(r.job_id)?.job_name) : 'Stock'],
      ['Ordered', fmtDate(r.order_date)], ['Expected', fmtDate(r.expected_date)], ['Received', r.received_date ? fmtDate(r.received_date) : null],
      ['Ship to', r.ship_to ? esc(r.ship_to) : null], ['Terms', r.payment_term_id ? esc(rec(r.payment_term_id)?.name) : null],
      ['Subtotal', money(r.subtotal)], ['Tax', money(r.tax_total)], ['Total', `<strong>${money(r.total)}</strong>`],
      ['QuickBooks', ['draft', 'cancelled'].includes(r.status) ? erpBadge(r, '') : erpBadge(r, 'Not pushed yet')], ['Memo', r.memo ? esc(r.memo) : null],
    ]);
    extra += `<div class="section-title">Lines</div><table><thead><tr><th>#</th><th>Item</th><th class="num">Ordered</th><th class="num">Received</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead><tbody>${r.lines.map((l) => `<tr><td>${l.line_no}</td><td>${l.inventory_item_id ? link('inventory-items', l.inventory_item_id, l.description) : esc(l.description)}${l.inventory_item_id ? `<div class="cell-sub mono">${esc(rec(l.inventory_item_id)?.sku || '')}</div>` : ''}</td><td class="num">${qtyFmt(l.qty, l.unit)}</td><td class="num">${(l.qty_received || 0) >= l.qty ? '<span class="badge good">' : '<span class="badge">'}${qtyFmt(l.qty_received || 0)}</span></td><td class="num">${money(l.rate)}</td><td class="num">${money(l.amount)}</td></tr>`).join('')}</tbody></table>`;
    if (canReceive) extra += `<div class="row-flex" style="margin-top:10px;gap:8px;align-items:center"><button class="btn primary" data-receive="${r.id}">Receive everything outstanding</button><span class="small muted">Adds ${qtyFmt(g.q - g.r)} to stock · POST /api/v1/purchase-orders/${esc(r.id)}/receive</span></div>`;
    extra += `<div class="section-title">Receipts</div>${r.receipts?.length ? `<ul class="timeline">${[...r.receipts].reverse().map((x) => `<li class="payment"><div>${x.lines.map((l) => `${qtyFmt(l.qty)} × ${esc(l.description)}`).join('<br>')}</div><div class="tl-when">${fmtDate(x.received_on)}</div></li>`).join('')}</ul>` : '<p class="muted small">Nothing received yet</p>'}`;
  } else if (obj === 'contracts') {
    title = `Contract ${r.contract_number}`;
    main = kv([
      ['Status', `${statusBadge(r.status)}${['draft', 'sent'].includes(r.status) ? ` <button class="btn sm primary" data-sign="${r.id}" style="margin-left:6px">Mark signed</button>` : ''}`],
      ['Job', link('jobs', r.job_id, rec(r.job_id)?.job_name)], ['Customer', link('customers', r.customer_id, customerName(r.customer_id))],
      ['Title', r.title ? esc(r.title) : null],
      ['Signed', r.signed_at ? `${fmtDate(r.signed_at)}${r.signed_by ? ` by ${esc(r.signed_by)}` : ''}` : null],
      ['Subtotal', money(r.subtotal)], ['Tax', money(r.tax_total)], ['Total', `<strong>${money(r.total)}</strong>`],
      ['QuickBooks', isSigned(r) ? erpBadge(r, 'Not pushed yet') : erpBadge(r, '')], ['Memo', r.memo ? esc(r.memo) : null],
    ]);
    extra += `<div class="section-title">Milestone schedule</div>${milestoneTable(r)}`;
    if (!isSigned(r)) extra += '<p class="small muted">Milestones can be completed once the contract is signed.</p>';
    extra += `<div class="section-title">Lines</div><table><thead><tr><th>#</th><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead><tbody>${r.lines.map((l) => `<tr><td>${l.line_no}</td><td>${esc(l.description)}${l.price_book_item_id ? `<div class="cell-sub">${link('price-book-items', l.price_book_item_id, rec(l.price_book_item_id)?.sku || l.price_book_item_id)}</div>` : ''}</td><td class="num">${l.qty} ${esc(l.unit)}</td><td class="num">${money(l.rate)}</td><td class="num">${money(l.amount)}</td></tr>`).join('')}</tbody></table>`;
  } else if (obj === 'inventory-items') {
    title = r.name;
    const a = r.attributes || {};
    main = kv([
      ['Type', link('inventory-types', r.inventory_type_id, rec(r.inventory_type_id)?.name)], ['SKU', r.sku ? `<span class="mono">${esc(r.sku)}</span>` : null],
      ['Location', r.location ? esc(r.location) : null],
      ['On hand', `<strong>${qtyFmt(r.on_hand, r.unit)}</strong>`], ['Committed to jobs', qtyFmt(r.committed)],
      ['Available', `${qtyFmt(r.available)}${isLow(r) ? ' <span class="badge warn">At or below reorder point</span>' : ''}`],
      ['On order', r.on_order ? qtyFmt(r.on_order) : null], ['Reorder point', qtyFmt(r.reorder_point)],
      ['Unit cost', money(r.unit_cost)], ['Stock value', money((r.unit_cost || 0) * r.on_hand)],
      ['Preferred supplier', r.preferred_supplier_id ? link('suppliers', r.preferred_supplier_id, rec(r.preferred_supplier_id)?.name) : null],
      ['Sold as', r.price_book_item_id ? link('price-book-items', r.price_book_item_id, rec(r.price_book_item_id)?.name) : null],
      ['Last received', r.last_received_at ? fmtDate(r.last_received_at) : null],
      ...Object.entries(a).map(([k, v]) => [titleCase(k), k === 'from_job' && rec(v) ? link('jobs', v, rec(v).job_name) : esc(v)]),
    ]);
    const pos = posForItem(r.id);
    extra += `<div class="section-title">Purchase orders</div>${pos.length ? `<table><tbody>${pos.map((p) => { const l = p.lines.find((x) => x.inventory_item_id === r.id); return `<tr class="row" data-open="purchase-orders:${p.id}"><td>${esc(p.po_number)}</td><td>${statusBadge(p.status)}</td><td class="num">${qtyFmt(l.qty_received || 0)} / ${qtyFmt(l.qty)}</td><td class="muted small">${fmtDate(p.order_date)}</td></tr>`; }).join('')}</tbody></table>` : '<p class="muted small">Not on any purchase order</p>'}`;
  } else if (obj === 'inventory-types') {
    title = r.name;
    main = kv([['Code', `<span class="mono">${esc(r.code)}</span>`], ['Tracking', r.tracking === 'slab' ? 'Per slab (lot, size, finish)' : 'Counted quantity'], ['Default unit', esc(r.unit)], ['Description', r.description ? esc(r.description) : null]]);
    const items = itemsOfType(r.id);
    extra += `<div class="section-title">Items</div>${items.length ? `<table><tbody>${items.map((i) => `<tr class="row" data-open="inventory-items:${i.id}"><td>${esc(i.name)}</td><td class="num">${qtyFmt(i.on_hand, i.unit)}</td><td>${isLow(i) ? '<span class="badge warn">Low</span>' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small">No items</p>'}`;
  } else if (obj === 'customers') {
    title = r.display_name;
    main = kv([
      ['Type', esc(titleCase(r.customer_type))], ['Company', r.company_name ? esc(r.company_name) : null],
      ['Contact', esc([r.contact?.first_name, r.contact?.last_name].filter(Boolean).join(' ')) || null],
      ['Email', r.contact?.email ? esc(r.contact.email) : null], ['Phone', r.contact?.phone ? esc(r.contact.phone) : null],
      ['Billing address', addrHtml(r.billing_address)], ['Terms', esc(rec(r.payment_term_id)?.name || '—')],
      ['Tax code', r.tax_code_id ? esc(rec(r.tax_code_id)?.name) : null], ['Notes', r.notes ? esc(r.notes) : null],
    ]);
    const jobs = jobsFor(r.id);
    extra += `<div class="section-title">Jobs</div>${jobs.length ? `<table><tbody>${jobs.map((j) => `<tr class="row" data-open="jobs:${j.id}"><td>${esc(j.job_name)}</td><td>${statusBadge(j.status)}</td><td>${srcBadge(j)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small">No jobs</p>'}`;
  } else {
    title = r.name || r.display_name || (r.amount !== undefined ? `${money(r.amount)} payment` : r.code) || r.id;
    const skip = new Set(['id', 'source', 'external_id', 'external_sync_token', 'created_at', 'updated_at']);
    main = kv(Object.entries(r).filter(([k]) => !skip.has(k)).map(([k, v]) => {
      if (k.endsWith('_id') && v && rec(v)) { const t = state.byId[v]; return [k, link(t.obj, v, recLabel(t.r))]; }
      if (v && typeof v === 'object') return [k, addrHtml(v) || `<span class="mono">${esc(JSON.stringify(v))}</span>`];
      if (typeof v === 'number' && /price|cost|amount/.test(k)) return [k, money(v)];
      return [k, v === null ? null : esc(v)];
    }));
  }

  const html = `${main}<div class="section-title">Sync</div>${sync}${extra}<div class="section-title">Raw JSON (as returned by the API)</div><pre class="json">${esc(JSON.stringify(r, null, 2))}</pre>`;
  openDrawer(`${esc(titleCase(SINGULAR[obj]))} · <span class="mono">${esc(r.id)}</span>`, title, html);
  if (silent) $('#drawer-body').scrollTop = bodyScroll;
  if (obj === 'jobs') {
    const tl = await api(`/api/v1/jobs/${r.id}/timeline`);
    const el = $('#tl');
    if (el) el.innerHTML = `<ul class="timeline">${[...tl.data].reverse().map((e) => `<li class="${{ material_received: 'payment', contract_signed: 'invoice', milestone_completed: 'deposit_met' }[e.type] || e.type}"><div>${esc(e.message)}${e.to && e.type === 'status_change' ? ` <span class="small muted">→ ${esc(STATUS_LABEL[e.to] || e.to)}</span>` : ''}</div><div class="tl-when">${new Date(e.at).toLocaleString()} · ${esc(e.type)}</div></li>`).join('')}</ul>`;
  }
}

async function openLog(id) {
  const l = state.logs.find((x) => x.id === id);
  if (!l) return;
  if (!('request_body' in l)) {
    try { Object.assign(l, (await (await fetch(`/mock/logs/${id}`)).json()).data || {}); } catch { /* show summary only */ }
  }
  state.drawer = { type: 'log', id };
  openDrawer(`${l.kind === 'webhook' ? 'Outbound webhook' : 'API call'} · ${fmtTime(l.at)}`, `${l.method} ${l.path}`, `
    ${kv([['Status', `<span class="status-code ${l.status >= 400 || !l.status ? 'err' : 'ok'}">${l.status || 'no response'}</span>`], ['Duration', `${l.duration_ms} ms`], ['Query', l.query ? `<span class="mono">${esc(l.query)}</span>` : null], ['Auth', l.auth ? esc(l.auth) : null], ['Client', l.user_agent ? `<span class="mono">${esc(l.user_agent)}</span>` : null]])}
    <div class="section-title">Request body</div><pre class="json">${esc(l.request_body ? JSON.stringify(l.request_body, null, 2) : '(none)')}</pre>
    <div class="section-title">Response body</div><pre class="json">${esc(l.response_body ? JSON.stringify(l.response_body, null, 2) : '(none)')}</pre>`);
}

// ------------------------------------------------------------------ toasts & live events

function toast(text, tag = 'QuickBooks', cls = '') {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span class="tag ${cls}">${esc(tag)}</span><span>${text}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 4200);
  while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
}

let changeBuffer = [];
let changeTimer;
function bufferChange(e) {
  changeBuffer.push(e);
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => {
    const groups = {};
    for (const c of changeBuffer) (groups[`${c.object}|${c.action}|${c.source}`] ||= []).push(c);
    for (const list of Object.values(groups)) {
      const c = list[0];
      const tag = c.source === 'quickbooks' ? 'QuickBooks' : 'QXM';
      if (list.length === 1) toast(`${titleCase(SINGULAR[c.object])} ${c.action}: <strong>${esc(c.label)}</strong>`, tag, tag === 'QXM' ? 'sys' : '');
      else toast(`${list.length} ${PLURAL[c.object]} ${c.action}`, tag, tag === 'QXM' ? 'sys' : '');
    }
    changeBuffer = [];
  }, 600);
}

function pushFeed(kind, html, at, id) {
  state.feed.unshift({ kind, html, at, id, isNew: true });
  state.feed = state.feed.slice(0, 200);
  setTimeout(() => { for (const f of state.feed) f.isNew = false; }, 2500);
}

function flash(id) {
  state.flash.add(id);
  setTimeout(() => state.flash.delete(id), 2600);
}

// Live updates: poll /mock/events?since=<seq> (works locally and on serverless hosting).
const HANDLERS = {
  change(e) {
    flash(e.id);
    const who = e.source === 'quickbooks' ? `<span class="badge qbo">${esc(e.external_id)}</span>` : '<span class="badge qxm">QXM</span>';
    if (!e.rule) pushFeed(e.action, `${titleCase(SINGULAR[e.object])} ${e.action} · <a href="#" data-open="${e.object}:${e.id}">${esc(e.label)}</a> ${who}`, e.at, e.id);
    bufferChange(e);
    scheduleRefresh();
  },
  job_status(e, at) {
    flash(e.job_id);
    const name = rec(e.job_id)?.job_name || e.job_id;
    pushFeed('rule', `<strong><a href="#" data-open="jobs:${e.job_id}">${esc(name)}</a></strong> moved ${esc(STATUS_LABEL[e.from] || e.from)} → <strong>${esc(STATUS_LABEL[e.to] || e.to)}</strong><div class="small muted">${esc(e.message)}</div>`, at, e.job_id);
    toast(`<strong>${esc(name)}</strong> → ${esc(STATUS_LABEL[e.to] || e.to)}`, 'QXM rule', 'rule');
    scheduleRefresh();
  },
  log(l) {
    state.logs.unshift(l);
    state.logs = state.logs.slice(0, 300);
    state.apiCalls += 1;
    $('#activity-count').textContent = state.apiCalls;
    if (state.view === 'activity' || state.view === 'overview') throttledRender();
  },
  async reset(e) {
    state.feed = []; state.logs = []; state.apiCalls = 0; $('#activity-count').textContent = '0';
    closeDrawer();
    await loadInfo(); await loadAll(); render();
    toast(`Sandbox reset (${esc(e.mode)})`, 'Mock', 'sys');
  },
  settings(s) { state.info.settings = s; },
  contract_signed(e, at) {
    flash(e.contract_id);
    pushFeed('rule', `<strong><a href="#" data-open="contracts:${e.contract_id}">${esc(e.contract_number)}</a></strong> signed${e.signed_by ? ` by ${esc(e.signed_by)}` : ''} · ${money(e.total)}<div class="small muted">contract.signed webhook sent</div>`, at, e.contract_id);
    toast(`<strong>${esc(e.contract_number)}</strong> signed · contract.signed sent`, 'QXM event', 'rule');
  },
  milestone_completed(e, at) {
    flash(e.contract_id);
    pushFeed('rule', `Milestone <strong>${esc(e.name)}</strong> completed on <a href="#" data-open="contracts:${e.contract_id}">${esc(e.contract_number)}</a> · ${money(e.amount)} to invoice<div class="small muted">milestone.completed webhook sent</div>`, at, e.contract_id);
    toast(`<strong>${esc(e.name)}</strong> completed · ${money(e.amount)} to invoice`, 'QXM event', 'rule');
  },
};

let eventSeq = null;
async function pollEvents() {
  try {
    const r = await (await fetch(eventSeq === null ? '/mock/events' : `/mock/events?since=${eventSeq}`, { cache: 'no-store' })).json();
    if (eventSeq !== null) for (const ev of r.events) await HANDLERS[ev.type]?.(ev.payload, ev.at);
    // the sequence only moves forward; if it went backwards the store was recreated
    eventSeq = r.events.length ? r.events.at(-1).seq : Math.max(eventSeq ?? 0, r.seq) === r.seq ? r.seq : r.seq;
    $('#conn-dot').className = 'dot live'; $('#conn-text').textContent = 'Live';
  } catch {
    $('#conn-dot').className = 'dot down'; $('#conn-text').textContent = 'Reconnecting…';
  }
  setTimeout(pollEvents, document.hidden ? 5000 : 1500);
}

let renderPending = false;
function throttledRender() {
  if (renderPending) return;
  renderPending = true;
  setTimeout(() => { renderPending = false; render(); }, 300);
}

// ------------------------------------------------------------------ render & events

function render() {
  const v = VIEWS[state.view];
  $('#view-title').textContent = v.title;
  $('#view-sub').textContent = v.sub;
  $('#search-wrap').style.display = v.filters === false ? 'none' : '';
  $('#source-filter').style.display = v.filters === false || v.filters === 'search' ? 'none' : '';
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === state.view));
  const scroll = $('#view').scrollTop;
  $('#view').innerHTML = v.render();
  $('#view').scrollTop = scroll;
  if (state.view === 'developer') hydrateDeveloper();
  $('#tenant-name').textContent = state.info.tenant.name;
  $('#seed-info').textContent = `Seeded ${ago(state.info.seeded_at)} · ${state.info.seed_mode}`;
}

function setView(view) {
  state.view = view;
  location.hash = view;
  $('#view').scrollTop = 0;
  render();
}

function seedFeed() {
  const all = OBJS.flatMap((o) => (state.data[o] || []).map((r) => ({ o, r })));
  all.sort((a, b) => (a.r.updated_at < b.r.updated_at ? 1 : -1));
  state.feed = all.slice(0, 15).map(({ o, r }) => ({
    kind: r.created_at === r.updated_at ? 'created' : 'updated',
    html: `${titleCase(SINGULAR[o])} ${r.created_at === r.updated_at ? 'created' : 'updated'} · <a href="#" data-open="${o}:${r.id}">${esc(recLabel(r))}</a> ${r.source === 'quickbooks' ? `<span class="badge qbo">${esc(r.external_id)}</span>` : '<span class="badge qxm">QXM</span>'}`,
    at: r.updated_at,
  }));
}

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-open],[data-view],[data-view-link],[data-log],[data-copy],[data-reset],[data-del-hook],[data-inv-type],[data-receive],[data-sign],[data-complete],#save-settings,#clear-logs,#add-hook,#drawer-close,#drawer-backdrop,#source-filter button');
  if (!t) return;
  if (t.matches('a')) ev.preventDefault();
  if (t.dataset.open) { const [obj, id] = t.dataset.open.split(':'); return openRecord(obj, id); }
  if (t.dataset.view) return setView(t.dataset.view);
  if (t.dataset.viewLink) return setView(t.dataset.viewLink);
  if (t.dataset.log) return openLog(t.dataset.log);
  if (t.dataset.invType !== undefined) { state.invType = t.dataset.invType || null; return render(); }
  if (t.dataset.sign) {
    t.disabled = true;
    try { const out = await api(`/api/v1/contracts/${t.dataset.sign}/sign`, { method: 'POST', body: JSON.stringify({ signed_by: 'Signed in QXM console' }) }); toast(`${esc(out.data.contract_number)} signed`, 'QXM', 'sys'); } catch (e) { toast(esc(e.message), 'Error', 'err'); t.disabled = false; }
    return;
  }
  if (t.dataset.complete) {
    const [cid, mid] = t.dataset.complete.split(':');
    t.disabled = true;
    try { await api(`/api/v1/contracts/${cid}/milestones/${mid}/complete`, { method: 'POST', body: '{}' }); } catch (e) { toast(esc(e.message), 'Error', 'err'); t.disabled = false; }
    return;
  }
  if (t.dataset.receive) {
    t.disabled = true;
    try { const out = await api(`/api/v1/purchase-orders/${t.dataset.receive}/receive`, { method: 'POST', body: '{}' }); toast(`${esc(out.data.po_number)} received into stock`, 'QXM', 'sys'); } catch (e) { toast(esc(e.message), 'Error', 'err'); t.disabled = false; }
    return;
  }
  if (t.dataset.copy) { await navigator.clipboard.writeText(t.dataset.copy); t.textContent = 'Copied'; setTimeout(() => { t.textContent = 'Copy'; }, 1200); return; }
  if (t.dataset.reset) {
    if (!t.classList.contains('armed')) { t.classList.add('armed'); t.dataset.label = t.textContent; t.textContent = 'Click again to confirm'; setTimeout(() => { t.classList.remove('armed'); t.textContent = t.dataset.label; }, 3500); return; }
    await adminFetch('/mock/reset', { method: 'POST', body: JSON.stringify({ mode: t.dataset.reset }) });
    return;
  }
  if (t.dataset.delHook) { await api(`/api/v1/webhooks/${t.dataset.delHook}`, { method: 'DELETE' }); return hydrateDeveloper(); }
  if (t.id === 'add-hook') {
    const url = $('#hook-url').value.trim(); const events = $('#hook-events').value.split(',').map((s) => s.trim()).filter(Boolean);
    try { await api('/api/v1/webhooks', { method: 'POST', body: JSON.stringify({ url, events }) }); toast('Webhook added', 'Mock', 'sys'); } catch (e) { toast(esc(e.message), 'Error', 'sys'); }
    return hydrateDeveloper();
  }
  if (t.id === 'save-settings') {
    const body = { latency_ms: Number($('#s-latency').value), error_rate: Number($('#s-error').value) / 100, rate_limit_per_minute: Number($('#s-rate').value), token_ttl_seconds: Number($('#s-ttl').value), force_auth_failure: $('#s-auth').checked };
    state.info.settings = await adminFetch('/mock/settings', { method: 'PATCH', body: JSON.stringify(body) });
    return toast('Failure simulation settings saved', 'Mock', 'sys');
  }
  if (t.id === 'clear-logs') { await adminFetch('/mock/logs', { method: 'DELETE' }); state.logs = []; return render(); }
  if (t.id === 'admin-unlock') {
    const v = $('#admin-token').value.trim(); if (!v) return;
    localStorage.setItem(ADMIN_KEY, v); await loadInfo();
    if (!state.info.admin) { localStorage.removeItem(ADMIN_KEY); toast('That admin token was not accepted', 'Error', 'err'); }
    else { toast('Admin unlocked', 'Mock', 'sys'); await loadAll(); }
    return render();
  }
  if (t.id === 'admin-lock') { ev.preventDefault(); localStorage.removeItem(ADMIN_KEY); await loadInfo(); toast('Admin locked', 'Mock', 'sys'); return render(); }
  if (t.id === 'drawer-close' || t.id === 'drawer-backdrop') return closeDrawer();
  if (t.closest('#source-filter')) { state.src = t.dataset.src; $$('#source-filter button').forEach((b) => b.classList.toggle('on', b === t)); return render(); }
});

document.addEventListener('change', async (ev) => {
  if (ev.target.id === 'hide-reads') { state.hideReads = ev.target.checked; render(); }
  if (ev.target.id === 'job-status') {
    try { await api(`/api/v1/jobs/${ev.target.dataset.id}`, { method: 'PATCH', body: JSON.stringify({ status: ev.target.value }) }); } catch (e) { toast(esc(e.message), 'Error', 'sys'); }
  }
});

let searchTimer;
$('#search').addEventListener('input', (ev) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.q = ev.target.value.trim(); render(); }, 150); });
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') closeDrawer();
  if (ev.key === 'Enter' && ev.target.id === 'admin-token') { ev.preventDefault(); $('#admin-unlock')?.click(); }
});
setInterval(() => $$('[data-ago]').forEach((el) => { el.textContent = ago(el.dataset.ago); }), 30000);

(async function boot() {
  await loadInfo();
  await loadAll();
  const logs = await (await fetch('/mock/logs?limit=300')).json();
  state.logs = logs.data;
  state.apiCalls = logs.data.length;
  $('#activity-count').textContent = state.apiCalls;
  seedFeed();
  const fromHash = location.hash.slice(1);
  if (VIEWS[fromHash]) state.view = fromHash;
  render();
  if (!new URLSearchParams(location.search).has('nolive')) pollEvents();
})();
