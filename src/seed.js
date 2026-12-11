// Seed data for the mock QXM sandbox.
// mode "seed"  -> a fabricator tenant with a little QXM-native data (nothing from QuickBooks yet)
// mode "empty" -> the tenant and credentials only

export const TENANT_ID = 'ten_cavecreek';

// Defaults are for local use. A hosted copy should override them with env vars (then reset the sandbox).
const env = process.env;
export const CREDENTIALS = {
  client_id: env.QXM_CLIENT_ID || 'qxm_sandbox_refold',
  client_secret: env.QXM_CLIENT_SECRET || 'qxm_sk_test_5f3c9a7e21d84b6c',
  username: env.QXM_USERNAME || 'demo@cavecreekstone.test',
  password: env.QXM_PASSWORD || 'Sandbox#2026',
  api_key: env.QXM_API_KEY || 'qxm_test_key_7d1e4b9a',
};

const daysAgo = (d, h = 0) => new Date(Date.now() - d * 864e5 - h * 36e5).toISOString();

export function buildSeed(mode = 'seed') {
  const db = {
    version: 1,
    seeded_at: new Date().toISOString(),
    seed_mode: mode,
    settings: {
      token_ttl_seconds: 3600,
      latency_ms: 0,
      error_rate: 0,
      rate_limit_per_minute: 0,
      force_auth_failure: false,
    },
    tenants: [{
      id: TENANT_ID,
      name: 'Cave Creek Stone Co.',
      plan: 'QXM Pro (sandbox)',
      timezone: 'America/Phoenix',
      currency: 'USD',
    }],
    oauth_clients: [{ client_id: CREDENTIALS.client_id, client_secret: CREDENTIALS.client_secret, tenant_id: TENANT_ID, name: 'Refold integration' }],
    users: [{ id: 'usr_1', email: CREDENTIALS.username, password: CREDENTIALS.password, name: 'Sandbox Admin', role: 'admin', tenant_id: TENANT_ID }],
    api_keys: [{ key: CREDENTIALS.api_key, tenant_id: TENANT_ID, name: 'Sandbox key' }],
    tokens: {},
    refresh_tokens: {},
    webhooks: [],
    counters: { cus: 110, job: 3020, pbi: 76, sup: 200, jin: 5000, jpy: 7000, pt: 10, tx: 20, whk: 1, inv_no: 1040 },
    collections: {
      customers: [],
      jobs: [],
      price_book_items: [],
      suppliers: [],
      job_invoices: [],
      job_payments: [],
      payment_terms: [],
      tax_codes: [],
    },
    timelines: {},
  };

  if (mode === 'empty') return db;

  const t = TENANT_ID;
  const c = db.collections;
  const base = (id, created) => ({
    id, tenant_id: t, external_id: null, external_sync_token: null, source: 'qxm',
    created_at: created, updated_at: created,
  });

  c.payment_terms.push({ ...base('pt_10', daysAgo(400)), name: 'Due on receipt', due_days: 0, discount_pct: 0, discount_days: 0, active: true });
  c.tax_codes.push({ ...base('tx_20', daysAgo(400)), code: 'NON', name: 'Non-taxable', rate_pct: 0, taxable: false, active: true });

  c.price_book_items.push(
    { ...base('pbi_75', daysAgo(300)), sku: 'FAB-TMPL', name: 'Digital Template & Measure', category: 'fabrication', unit: 'each', unit_price: 175, cost: 60, taxable: false, preferred_supplier_id: null, description: 'On-site digital templating', active: true },
    { ...base('pbi_76', daysAgo(300)), sku: 'CUT-UMS', name: 'Undermount Sink Cutout', category: 'cutout', unit: 'each', unit_price: 225, cost: 40, taxable: false, preferred_supplier_id: null, description: 'Polished undermount sink cutout', active: true },
  );

  c.customers.push(
    { ...base('cus_109', daysAgo(120)), customer_type: 'homeowner', display_name: 'Maria Delgado', company_name: null,
      contact: { first_name: 'Maria', last_name: 'Delgado', email: 'maria.delgado@example.com', phone: '(480) 555-0141' },
      billing_address: { line1: '7720 E Highland Ave', line2: null, city: 'Scottsdale', state: 'AZ', zip: '85251', country: 'US' },
      payment_term_id: 'pt_10', tax_code_id: null, tax_exempt: false, notes: 'Walk-in customer, showroom visit', active: true },
    { ...base('cus_110', daysAgo(90)), customer_type: 'designer', display_name: 'Lumen Interior Design', company_name: 'Lumen Interior Design LLC',
      contact: { first_name: 'Priya', last_name: 'Raman', email: 'priya@lumeninteriors.example', phone: '(602) 555-0188' },
      billing_address: { line1: '1 N Central Ave, Ste 400', line2: null, city: 'Phoenix', state: 'AZ', zip: '85004', country: 'US' },
      payment_term_id: 'pt_10', tax_code_id: null, tax_exempt: false, notes: null, active: true },
  );

  c.jobs.push(
    { ...base('job_3019', daysAgo(40)), customer_id: 'cus_109', job_name: 'Delgado – Primary Bath Vanity',
      site_address: { line1: '7720 E Highland Ave', city: 'Scottsdale', state: 'AZ', zip: '85251' },
      status: 'fabricating', deposit_required_pct: 50, deposit_paid: true, contract_amount: 3400,
      template_date: daysAgo(20).slice(0, 10), install_date: null, notes: null },
    { ...base('job_3020', daysAgo(6)), customer_id: 'cus_110', job_name: 'Lumen – Camelback Condo Kitchen',
      site_address: { line1: '2211 E Camelback Rd #1504', city: 'Phoenix', state: 'AZ', zip: '85016' },
      status: 'quoted', deposit_required_pct: 50, deposit_paid: false, contract_amount: 11850,
      template_date: null, install_date: null, notes: 'Waiting on slab selection' },
  );

  db.timelines.job_3019 = [
    { at: daysAgo(40), type: 'created', message: 'Job created in QXM', from: null, to: 'quoted' },
    { at: daysAgo(33), type: 'status_change', message: 'Deposit received', from: 'awaiting_deposit', to: 'ready_to_template' },
    { at: daysAgo(20), type: 'status_change', message: 'Templated on site', from: 'ready_to_template', to: 'templated' },
    { at: daysAgo(12), type: 'status_change', message: 'Slabs on the saw', from: 'templated', to: 'fabricating' },
  ];
  db.timelines.job_3020 = [
    { at: daysAgo(6), type: 'created', message: 'Job created in QXM', from: null, to: 'quoted' },
  ];

  return db;
}
