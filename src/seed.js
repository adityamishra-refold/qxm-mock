// Seed data for the mock QXM sandbox.
// mode "seed"  -> a fabricator tenant with a few months of QXM-native history (nothing from QuickBooks yet)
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
    counters: { cus: 110, job: 3025, pbi: 76, sup: 200, jin: 5000, jpy: 7000, pt: 10, tx: 20, whk: 1, inv_no: 1040, ity: 6, itm: 822, po: 2207, po_no: 2207, ctr: 1108, ctr_no: 1108, ms: 20 },
    collections: {
      customers: [],
      jobs: [],
      price_book_items: [],
      suppliers: [],
      job_invoices: [],
      job_payments: [],
      payment_terms: [],
      tax_codes: [],
      inventory_types: [],
      inventory_items: [],
      purchase_orders: [],
      contracts: [],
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

  const day = (d) => daysAgo(d).slice(0, 10);
  const r2 = (n) => Math.round(n * 100) / 100;

  c.payment_terms.push({ ...base('pt_10', daysAgo(400)), name: 'Due on receipt', due_days: 0, discount_pct: 0, discount_days: 0, active: true });
  c.tax_codes.push({ ...base('tx_20', daysAgo(400)), code: 'NON', name: 'Non-taxable', rate_pct: 0, taxable: false, active: true });

  // ---- suppliers
  const sup = (id, name, first, last, email, phone, city, acct) => ({ ...base(id, daysAgo(380)), name,
    contact: { first_name: first, last_name: last, email, phone },
    address: { line1: null, line2: null, city, state: 'AZ', zip: null, country: 'US' }, account_number: acct, payment_term_id: null, active: true });
  c.suppliers.push(
    sup('sup_196', 'Sonoran Slab Gallery', 'Marco', 'Villa', 'orders@sonoranslab.example', '(602) 555-0110', 'Phoenix', 'CCS-4410'),
    sup('sup_197', 'Copperstate Quartz Supply', 'Dana', 'Whitlock', 'sales@copperstatequartz.example', '(480) 555-0122', 'Chandler', 'CQ-20931'),
    sup('sup_198', 'Red Rock Stone Imports', 'Luis', 'Ortega', 'luis@redrockstone.example', '(623) 555-0134', 'Glendale', 'RR-778'),
    sup('sup_199', 'Valley Sink & Fixture', 'Amy', 'Tran', 'amy@valleysink.example', '(480) 555-0156', 'Mesa', 'VSF-1180'),
    sup('sup_200', 'Mesa Edge Tooling', 'Greg', 'Holt', 'greg@mesaedge.example', '(480) 555-0163', 'Mesa', 'MET-052'),
  );

  // ---- price book
  const pbi = (id, sku, name, category, unit, unit_price, cost, taxable, supplier, description) =>
    ({ ...base(id, daysAgo(300)), sku, name, category, unit, unit_price, cost, taxable, preferred_supplier_id: supplier, description, active: true });
  c.price_book_items.push(
    pbi('pbi_62', 'QX-CAL-3CM', 'Calacatta Lusso Quartz 3cm', 'material', 'sqft', 89, 41, true, 'sup_197', 'Premium white quartz, bold grey veining'),
    pbi('pbi_63', 'QX-PWH-3CM', 'Polar White Quartz 3cm', 'material', 'sqft', 58, 24, true, 'sup_197', 'Solid white quartz, builder favourite'),
    pbi('pbi_64', 'GR-ABK-3CM', 'Absolute Black Granite 3cm', 'material', 'sqft', 62, 27, true, 'sup_196', 'Honed or polished'),
    pbi('pbi_65', 'QZ-TAJ-3CM', 'Taj Mahal Quartzite 3cm', 'material', 'sqft', 115, 58, true, 'sup_198', 'Natural quartzite, warm cream tones'),
    pbi('pbi_66', 'GR-DSB-3CM', 'Desert Sand Granite 3cm', 'material', 'sqft', 54, 22, true, 'sup_196', 'Value granite, tan and gold'),
    pbi('pbi_67', 'FAB-3CM', 'Fabrication – 3cm', 'fabrication', 'sqft', 18, 7, false, null, 'Cutting, seaming and polishing'),
    pbi('pbi_68', 'EDG-EASE', 'Eased Edge', 'edge_profile', 'lf', 0, 0, false, null, 'Standard edge, included'),
    pbi('pbi_69', 'EDG-OGEE', 'Ogee Edge', 'edge_profile', 'lf', 38, 12, false, 'sup_200', 'Decorative ogee profile'),
    pbi('pbi_70', 'EDG-MITR', 'Mitered Edge 6"', 'edge_profile', 'lf', 65, 24, false, null, 'Waterfall-look thick edge'),
    pbi('pbi_71', 'CUT-COOK', 'Cooktop Cutout', 'cutout', 'each', 150, 30, false, null, 'Drop-in cooktop cutout'),
    pbi('pbi_72', 'CUT-FCT', 'Faucet Hole', 'cutout', 'each', 35, 5, false, null, 'Core-drilled faucet or accessory hole'),
    pbi('pbi_73', 'INS-STD', 'Standard Install', 'install', 'sqft', 12, 5, false, null, 'Two-person install crew'),
    pbi('pbi_74', 'INS-BSP', '4" Backsplash Install', 'install', 'lf', 22, 8, false, null, 'Matching 4" backsplash'),
    pbi('pbi_61', 'ACC-SNK32', 'Stainless Undermount Sink 32"', 'accessory', 'each', 389, 210, true, 'sup_199', '16-gauge single bowl'),
    pbi('pbi_60', 'ACC-SEAL', 'Stone Sealer Application', 'accessory', 'each', 95, 15, false, null, 'Penetrating sealer, natural stone only'),
    pbi('pbi_75', 'FAB-TMPL', 'Digital Template & Measure', 'fabrication', 'each', 175, 60, false, null, 'On-site digital templating'),
    pbi('pbi_76', 'CUT-UMS', 'Undermount Sink Cutout', 'cutout', 'each', 225, 40, false, null, 'Polished undermount sink cutout'),
  );
  const priceOf = Object.fromEntries(c.price_book_items.map((p) => [p.id, p]));

  // ---- customers
  const cus = (id, days, customer_type, display_name, company_name, first, last, email, phone, line1, city, zip, notes = null) => ({
    ...base(id, daysAgo(days)), customer_type, display_name, company_name,
    contact: { first_name: first, last_name: last, email, phone },
    billing_address: { line1, line2: null, city, state: 'AZ', zip, country: 'US' },
    payment_term_id: 'pt_10', tax_code_id: null, tax_exempt: false, notes, active: true });
  c.customers.push(
    cus('cus_101', 210, 'builder', 'Grayhawk Custom Homes', 'Grayhawk Custom Homes Inc.', 'Tom', 'Becker', 'purchasing@grayhawkhomes.example', '(480) 555-0102', '20199 N 76th St', 'Scottsdale', '85255', 'Volume builder: 3cm quartz standard spec'),
    cus('cus_102', 190, 'dealer', 'Tempe Cabinet Co.', 'Tempe Cabinet Co. LLC', 'Sandra', 'Ruiz', 'sandra@tempecabinet.example', '(480) 555-0117', '1440 W University Dr', 'Tempe', '85281'),
    cus('cus_103', 75, 'homeowner', 'Robert & Lena Okafor', null, 'Robert', 'Okafor', 'r.okafor@example.com', '(602) 555-0129', '4120 E Sierra Vista Dr', 'Phoenix', '85018'),
    cus('cus_104', 170, 'commercial', 'Ironwood Property Group', 'Ironwood Property Group LLC', 'Kevin', 'Marsh', 'facilities@ironwoodpg.example', '(602) 555-0145', '3800 N Central Ave, Ste 900', 'Phoenix', '85012', 'Net invoicing via property manager'),
    cus('cus_105', 140, 'designer', 'Studio Mesa Design', 'Studio Mesa Design', 'Elena', 'Park', 'elena@studiomesa.example', '(480) 555-0152', '7014 E Camelback Rd', 'Scottsdale', '85251'),
    cus('cus_106', 60, 'homeowner', 'James Whitfield', null, 'James', 'Whitfield', 'jwhitfield@example.com', '(480) 555-0167', '9312 E Mountain Spring Rd', 'Scottsdale', '85255'),
    cus('cus_107', 160, 'builder', 'Fountain Hills Remodeling', 'Fountain Hills Remodeling Co.', 'Brian', 'Ng', 'office@fhremodel.example', '(480) 555-0174', '16810 E Ave of the Fountains', 'Fountain Hills', '85268'),
    cus('cus_108', 95, 'homeowner', 'Daniel & Mei Chen', null, 'Daniel', 'Chen', 'dchen@example.com', '(480) 555-0181', '2733 E Quiet Hollow Ln', 'Phoenix', '85050'),
    cus('cus_109', 120, 'homeowner', 'Maria Delgado', null, 'Maria', 'Delgado', 'maria.delgado@example.com', '(480) 555-0141', '7720 E Highland Ave', 'Scottsdale', '85251', 'Walk-in customer, showroom visit'),
    cus('cus_110', 90, 'designer', 'Lumen Interior Design', 'Lumen Interior Design LLC', 'Priya', 'Raman', 'priya@lumeninteriors.example', '(602) 555-0188', '1 N Central Ave, Ste 400', 'Phoenix', '85004'),
  );

  // ---- jobs, invoices, payments, timelines
  // history: [daysAgo, status reached]; the job ends in the last status.
  const STATUS_MSG = {
    awaiting_deposit: 'Waiting on deposit',
    ready_to_template: 'Deposit received – ready to schedule templating',
    templated: 'Templated on site',
    fabricating: 'Slabs on the saw',
    install_scheduled: 'Install scheduled',
    complete: 'Installed and signed off',
  };
  let invNo = 1028; let jin = 4988; let jpy = 6988;
  const job = ({ id, customer, name, created, contract, site, history = [], lines, deposit = [], final = null, template = null, install = null, notes = null }) => {
    const customer_id = customer;
    const status = history.length ? history[history.length - 1][1] : 'quoted';
    const tl = [{ at: daysAgo(created), type: 'created', message: 'Job created in QXM', from: null, to: 'quoted' }];
    let prev = 'quoted';
    const invoice = (type, days, invLines, payments) => {
      const total = r2(invLines.reduce((s, l) => s + l.amount, 0));
      const inv = { ...base(`jin_${++jin}`, daysAgo(days)), job_id: id, customer_id, invoice_number: `INV-${++invNo}`, invoice_type: type,
        issue_date: day(days), due_date: day(days), payment_term_id: 'pt_10', tax_code_id: 'tx_20', lines: invLines,
        subtotal: total, tax_total: 0, total, amount_paid: 0, balance_due: total, status: 'open', memo: null };
      c.job_invoices.push(inv);
      if (type === 'deposit') tl.push({ at: daysAgo(days), type: 'invoice', message: `Deposit invoice ${inv.invoice_number} issued for $${total.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, ref: inv.id });
      for (const [pDays, amount, method, reference] of payments) {
        const p = { ...base(`jpy_${++jpy}`, daysAgo(pDays)), job_invoice_id: inv.id, job_id: id, customer_id, amount, paid_on: day(pDays), method, reference };
        c.job_payments.push(p);
        inv.amount_paid = r2(inv.amount_paid + amount);
        tl.push({ at: daysAgo(pDays), type: 'payment', message: `Payment of $${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} received on ${inv.invoice_number} (${method} ${reference})`, ref: p.id });
      }
      inv.balance_due = r2(total - inv.amount_paid);
      inv.status = inv.balance_due <= 0 ? 'paid' : inv.amount_paid > 0 ? 'partial' : 'open';
      inv.updated_at = payments.length ? daysAgo(Math.min(...payments.map((p) => p[0]))) : inv.created_at;
      return inv;
    };
    const depAmount = r2(contract / 2);
    if (deposit.length || history.some(([, s]) => s === 'awaiting_deposit')) {
      const issued = history.find(([, s]) => s === 'awaiting_deposit')?.[0] ?? created - 1;
      invoice('deposit', issued, [{ line_no: 1, description: `50% deposit – ${name}`, qty: 1, unit: 'each', rate: depAmount, amount: depAmount, price_book_item_id: null }], deposit);
    }
    for (const [d, to] of history) {
      if (to === 'ready_to_template') tl.push({ at: daysAgo(d), type: 'deposit_met', message: `Deposit requirement met: $${depAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })} paid = 50% of $${contract.toLocaleString('en-US', { minimumFractionDigits: 2 })} contract (needs 50%)` });
      tl.push({ at: daysAgo(d), type: 'status_change', message: STATUS_MSG[to], from: prev, to });
      prev = to;
    }
    if (final) {
      const [fDays, payments] = final;
      const rest = r2(contract - depAmount);
      invoice('final', fDays, [{ line_no: 1, description: `Balance due on completion – ${name}`, qty: 1, unit: 'each', rate: rest, amount: rest, price_book_item_id: null }], payments);
    }
    tl.sort((x, y) => x.at.localeCompare(y.at));
    const lastAt = tl[tl.length - 1].at;
    c.jobs.push({ ...base(id, daysAgo(created)), updated_at: lastAt, customer_id, job_name: name, site_address: { ...site, state: 'AZ' },
      status, deposit_required_pct: 50, deposit_paid: ['ready_to_template', 'templated', 'fabricating', 'install_scheduled', 'complete'].includes(status),
      contract_amount: contract, template_date: template, install_date: install, notes,
      estimate_lines: lines.map(([pid, qty], i) => ({ line_no: i + 1, price_book_item_id: pid, description: priceOf[pid].name, qty, unit: priceOf[pid].unit, rate: priceOf[pid].unit_price, amount: r2(qty * priceOf[pid].unit_price) })) });
    db.timelines[id] = tl;
  };

  job({ id: 'job_3009', customer: 'cus_104', name: 'Ironwood – Lobby Reception Desk', created: 150, contract: 9400,
    site: { line1: '3800 N Central Ave', city: 'Phoenix', zip: '85012' },
    history: [[148, 'awaiting_deposit'], [141, 'ready_to_template'], [133, 'templated'], [124, 'fabricating'], [116, 'install_scheduled'], [109, 'complete']],
    deposit: [[141, 4700, 'ach', 'ACH-55102']], final: [108, [[94, 4700, 'check', 'CHK 20817']]],
    lines: [['pbi_65', 48], ['pbi_67', 48], ['pbi_70', 22], ['pbi_73', 48]], template: day(133), install: day(109) });
  job({ id: 'job_3010', customer: 'cus_101', name: 'Grayhawk – Lot 17 Kitchen', created: 118, contract: 18200,
    site: { line1: '7742 E Lot 17, Grayhawk Pkwy', city: 'Scottsdale', zip: '85255' },
    history: [[117, 'awaiting_deposit'], [112, 'ready_to_template'], [101, 'templated'], [93, 'fabricating'], [86, 'install_scheduled'], [79, 'complete']],
    deposit: [[112, 9100, 'ach', 'ACH-55218']], final: [78, [[61, 6000, 'ach', 'ACH-56003']]],
    lines: [['pbi_62', 110], ['pbi_67', 110], ['pbi_76', 1], ['pbi_71', 1], ['pbi_74', 32], ['pbi_73', 110]], template: day(101), install: day(79),
    notes: 'Final invoice partly paid – builder pays on draw schedule' });
  job({ id: 'job_3011', customer: 'cus_107', name: 'Fountain Hills – Hall Bath', created: 44, contract: 2900,
    site: { line1: '15020 E Palomino Blvd', city: 'Fountain Hills', zip: '85268' },
    history: [[43, 'awaiting_deposit'], [38, 'ready_to_template'], [30, 'templated'], [19, 'fabricating'], [6, 'install_scheduled']],
    deposit: [[38, 1450, 'check', 'CHK 4471']], lines: [['pbi_63', 18], ['pbi_67', 18], ['pbi_76', 1], ['pbi_72', 1], ['pbi_73', 18]],
    template: day(30), install: day(-4) });
  job({ id: 'job_3012', customer: 'cus_108', name: 'Chen – Kitchen & Island', created: 70, contract: 13900,
    site: { line1: '2733 E Quiet Hollow Ln', city: 'Phoenix', zip: '85050' },
    history: [[69, 'awaiting_deposit'], [63, 'ready_to_template'], [52, 'templated'], [37, 'fabricating'], [9, 'install_scheduled']],
    deposit: [[66, 3000, 'card', 'ch_3QX2a91'], [63, 3950, 'check', 'CHK 1182']],
    lines: [['pbi_64', 92], ['pbi_67', 92], ['pbi_69', 24], ['pbi_76', 1], ['pbi_61', 1], ['pbi_71', 1], ['pbi_73', 92]],
    template: day(52), install: day(-2), notes: 'Island has a 14" overhang – needs steel supports' });
  job({ id: 'job_3013', customer: 'cus_104', name: 'Ironwood – Office Breakroom', created: 32, contract: 6800,
    site: { line1: '2150 E Highland Ave, Ste 210', city: 'Phoenix', zip: '85016' },
    history: [[31, 'awaiting_deposit'], [27, 'ready_to_template'], [18, 'templated'], [5, 'fabricating']],
    deposit: [[27, 3400, 'ach', 'ACH-57140']], lines: [['pbi_66', 54], ['pbi_67', 54], ['pbi_76', 1], ['pbi_74', 20], ['pbi_73', 54]], template: day(18) });
  job({ id: 'job_3014', customer: 'cus_102', name: 'Tempe Cabinet – Rental Turnover (3 units)', created: 26, contract: 5200,
    site: { line1: '1201 E Apache Blvd', city: 'Tempe', zip: '85281' },
    history: [[25, 'awaiting_deposit'], [21, 'ready_to_template'], [4, 'templated']],
    deposit: [[21, 2600, 'check', 'CHK 9034']], lines: [['pbi_66', 60], ['pbi_67', 60], ['pbi_76', 3], ['pbi_73', 60]], template: day(4) });
  job({ id: 'job_3015', customer: 'cus_101', name: 'Grayhawk – Lot 22 Kitchen & Baths', created: 22, contract: 21400,
    site: { line1: '7790 E Lot 22, Grayhawk Pkwy', city: 'Scottsdale', zip: '85255' },
    history: [[21, 'awaiting_deposit'], [16, 'ready_to_template'], [3, 'templated']],
    deposit: [[16, 10700, 'ach', 'ACH-57402']], lines: [['pbi_62', 128], ['pbi_67', 128], ['pbi_76', 3], ['pbi_71', 1], ['pbi_74', 46], ['pbi_73', 128]], template: day(3) });
  job({ id: 'job_3016', customer: 'cus_105', name: 'Studio Mesa – Arcadia Residence Kitchen', created: 15, contract: 8900,
    site: { line1: '4602 E Calle Ventura', city: 'Phoenix', zip: '85018' },
    history: [[14, 'awaiting_deposit'], [8, 'ready_to_template']],
    deposit: [[8, 4450, 'card', 'ch_3QX7f20']], lines: [['pbi_65', 52], ['pbi_67', 52], ['pbi_70', 12], ['pbi_76', 1], ['pbi_60', 1], ['pbi_73', 52]],
    notes: 'Designer wants to approve slab layout before cutting' });
  job({ id: 'job_3017', customer: 'cus_106', name: 'Whitfield – Kitchen Remodel', created: 10, contract: 12600,
    site: { line1: '9312 E Mountain Spring Rd', city: 'Scottsdale', zip: '85255' },
    history: [[9, 'awaiting_deposit']], deposit: [[4, 2000, 'card', 'ch_3QX9b77']],
    lines: [['pbi_62', 84], ['pbi_67', 84], ['pbi_76', 1], ['pbi_61', 1], ['pbi_74', 28], ['pbi_73', 84]],
    notes: 'Paid $2,000 of the $6,300 deposit so far' });
  job({ id: 'job_3018', customer: 'cus_103', name: 'Okafor – Outdoor Kitchen', created: 3, contract: 7400,
    site: { line1: '4120 E Sierra Vista Dr', city: 'Phoenix', zip: '85018' },
    lines: [['pbi_64', 46], ['pbi_67', 46], ['pbi_71', 1], ['pbi_73', 46]], notes: 'Quote sent – waiting on customer sign-off' });
  job({ id: 'job_3019', customer: 'cus_109', name: 'Delgado – Primary Bath Vanity', created: 40, contract: 3400,
    site: { line1: '7720 E Highland Ave', city: 'Scottsdale', zip: '85251' },
    history: [[39, 'awaiting_deposit'], [33, 'ready_to_template'], [20, 'templated'], [12, 'fabricating']],
    deposit: [[33, 1700, 'card', 'ch_3QWz4c1']], lines: [['pbi_63', 22], ['pbi_67', 22], ['pbi_76', 2], ['pbi_72', 2], ['pbi_73', 22]], template: day(20) });
  job({ id: 'job_3020', customer: 'cus_110', name: 'Lumen – Camelback Condo Kitchen', created: 6, contract: 11850,
    site: { line1: '2211 E Camelback Rd #1504', city: 'Phoenix', zip: '85016' },
    lines: [['pbi_65', 64], ['pbi_67', 64], ['pbi_70', 16], ['pbi_76', 1], ['pbi_73', 64]], notes: 'Waiting on slab selection' });
  // quoted jobs whose contracts are out for signature (CTR-1113..1117)
  job({ id: 'job_3021', customer: 'cus_101', name: 'Grayhawk – Lot 31 Kitchen', created: 5, contract: 5800,
    site: { line1: '20311 N 77th Pl', city: 'Scottsdale', zip: '85255' },
    lines: [['pbi_63', 58], ['pbi_67', 58], ['pbi_76', 1], ['pbi_61', 1], ['pbi_73', 58]], notes: 'Builder spec kitchen – contract sent to purchasing' });
  job({ id: 'job_3022', customer: 'cus_105', name: 'Studio Mesa – Paradise Valley Primary Bath', created: 4, contract: 5600,
    site: { line1: '6120 N Invergordon Rd', city: 'Paradise Valley', zip: '85253' },
    lines: [['pbi_62', 38], ['pbi_67', 38], ['pbi_76', 2], ['pbi_72', 2], ['pbi_69', 14], ['pbi_73', 38]], notes: 'Double vanity with ogee edge' });
  job({ id: 'job_3023', customer: 'cus_104', name: 'Ironwood – Suite 1200 Pantry', created: 4, contract: 2800,
    site: { line1: '3800 N Central Ave, Ste 1200', city: 'Phoenix', zip: '85012' },
    lines: [['pbi_66', 30], ['pbi_67', 30], ['pbi_76', 1], ['pbi_73', 30]], notes: 'Tenant improvement – after-hours install required' });
  job({ id: 'job_3024', customer: 'cus_108', name: 'Chen – Laundry & Mudroom', created: 2, contract: 2650,
    site: { line1: '2733 E Quiet Hollow Ln', city: 'Phoenix', zip: '85050' },
    lines: [['pbi_64', 26], ['pbi_67', 26], ['pbi_76', 1], ['pbi_73', 26]], notes: 'Repeat customer – matching the kitchen granite' });
  job({ id: 'job_3025', customer: 'cus_110', name: 'Lumen – Biltmore Penthouse Kitchen', created: 3, contract: 15200,
    site: { line1: '2402 E Esplanade Ln, PH 2', city: 'Phoenix', zip: '85016' },
    lines: [['pbi_65', 92], ['pbi_67', 92], ['pbi_70', 22], ['pbi_71', 1], ['pbi_76', 1], ['pbi_73', 92]], notes: 'Waterfall island, mitered edges' });

  // ---- inventory: types, stock on hand, purchase orders
  const ity = (id, code, name, tracking, unit, description) => ({ ...base(id, daysAgo(400)), code, name, tracking, unit, description, active: true });
  c.inventory_types.push(
    ity('ity_1', 'SLAB', 'Slabs', 'slab', 'slab', 'Full slabs, tracked per slab with lot and size'),
    ity('ity_2', 'REMNANT', 'Remnants', 'slab', 'each', 'Offcuts kept for vanities and small tops'),
    ity('ity_3', 'SINK', 'Sinks', 'quantity', 'each', 'Kitchen and vanity sinks'),
    ity('ity_4', 'FIXTURE', 'Faucets & fixtures', 'quantity', 'each', 'Faucets, soap dispensers, air switches'),
    ity('ity_5', 'SUPPLY', 'Shop supplies', 'quantity', 'each', 'Adhesives, sealers, sink clips'),
    ity('ity_6', 'TOOL', 'Tooling', 'quantity', 'each', 'Saw blades, core bits, profile wheels'),
  );
  const itm = (id, type, sku, name, unit, on_hand, committed, reorder_point, unit_cost, supplier, pbiId, location, attributes, days = 200) => ({
    ...base(id, daysAgo(days)), inventory_type_id: type, sku, name, unit, on_hand, committed, available: r2(on_hand - committed), on_order: 0,
    reorder_point, unit_cost, preferred_supplier_id: supplier, price_book_item_id: pbiId, location, attributes, last_received_at: null, active: true });
  const slab = (size, finish, lot) => ({ thickness: '3cm', size, finish, lot });
  c.inventory_items.push(
    itm('itm_801', 'ity_1', 'SLB-CAL-3CM', 'Calacatta Lusso Quartz 3cm slab', 'slab', 14, 9, 6, 2350, 'sup_197', 'pbi_62', 'Yard A · rack 1', slab('130 x 65 in', 'polished', 'CQ-24-0918')),
    itm('itm_802', 'ity_1', 'SLB-PWH-3CM', 'Polar White Quartz 3cm slab', 'slab', 22, 6, 8, 1370, 'sup_197', 'pbi_63', 'Yard A · rack 2', slab('130 x 65 in', 'polished', 'CQ-24-1102')),
    itm('itm_803', 'ity_1', 'SLB-ABK-3CM', 'Absolute Black Granite 3cm slab', 'slab', 5, 3, 4, 1540, 'sup_196', 'pbi_64', 'Yard B · rack 1', slab('118 x 70 in', 'honed', 'SSG-7741')),
    itm('itm_804', 'ity_1', 'SLB-TAJ-3CM', 'Taj Mahal Quartzite 3cm slab', 'slab', 2, 2, 3, 3300, 'sup_198', 'pbi_65', 'Yard B · rack 3', slab('122 x 74 in', 'leathered', 'RR-QZ-311')),
    itm('itm_805', 'ity_1', 'SLB-DSB-3CM', 'Desert Sand Granite 3cm slab', 'slab', 9, 4, 4, 1250, 'sup_196', 'pbi_66', 'Yard B · rack 2', slab('116 x 68 in', 'polished', 'SSG-7802')),
    itm('itm_806', 'ity_2', 'REM-CAL-0412', 'Calacatta Lusso remnant 48 x 30', 'each', 1, 0, 0, 0, null, 'pbi_62', 'Remnant rack R2', { thickness: '3cm', size: '48 x 30 in', from_job: 'job_3010' }),
    itm('itm_807', 'ity_2', 'REM-ABK-0415', 'Absolute Black remnant 62 x 26', 'each', 1, 1, 0, 0, null, 'pbi_64', 'Remnant rack R1', { thickness: '3cm', size: '62 x 26 in', from_job: 'job_3012' }),
    itm('itm_808', 'ity_2', 'REM-TAJ-0420', 'Taj Mahal remnant 40 x 22', 'each', 1, 0, 0, 0, null, 'pbi_65', 'Remnant rack R3', { thickness: '3cm', size: '40 x 22 in', from_job: 'job_3009' }),
    itm('itm_809', 'ity_2', 'REM-PWH-0422', 'Polar White remnant 70 x 25', 'each', 2, 0, 0, 0, null, 'pbi_63', 'Remnant rack R2', { thickness: '3cm', size: '70 x 25 in' }),
    itm('itm_810', 'ity_3', 'SNK-SS-32', 'Stainless undermount sink 32" single bowl', 'each', 10, 3, 4, 210, 'sup_199', 'pbi_61', 'Warehouse · bay 4', { gauge: 16, finish: 'brushed' }),
    itm('itm_811', 'ity_3', 'SNK-SS-3350', 'Stainless undermount sink 33" 50/50 double', 'each', 1, 1, 3, 265, 'sup_199', null, 'Warehouse · bay 4', { gauge: 16, finish: 'brushed' }),
    itm('itm_812', 'ity_3', 'SNK-VAN-OVL', 'Vanity oval sink, white porcelain', 'each', 12, 2, 6, 48, 'sup_199', null, 'Warehouse · bay 5', { size: '17 x 14 in' }),
    itm('itm_813', 'ity_3', 'SNK-FRM-30', 'Fireclay farmhouse sink 30"', 'each', 1, 0, 1, 610, 'sup_199', null, 'Warehouse · bay 5', { color: 'white' }),
    itm('itm_814', 'ity_4', 'FXT-FCT-PD', 'Pull-down kitchen faucet, brushed nickel', 'each', 5, 1, 3, 145, 'sup_199', null, 'Warehouse · bay 6', {}),
    itm('itm_815', 'ity_4', 'FXT-SOAP', 'Countertop soap dispenser', 'each', 9, 0, 4, 18, 'sup_199', null, 'Warehouse · bay 6', {}),
    itm('itm_816', 'ity_4', 'FXT-AIRSW', 'Disposal air switch kit', 'each', 3, 0, 4, 39, 'sup_199', null, 'Warehouse · bay 6', {}),
    itm('itm_817', 'ity_5', 'SUP-EPX-KG', 'Knife-grade epoxy, 2-part (case)', 'each', 7, 0, 4, 64, 'sup_200', null, 'Shop · cage', {}),
    itm('itm_818', 'ity_5', 'SUP-SEAL-GAL', 'Penetrating stone sealer (gallon)', 'each', 3, 0, 4, 72, 'sup_200', 'pbi_60', 'Shop · cage', {}),
    itm('itm_819', 'ity_5', 'SUP-CLIP-50', 'Undermount sink clips (box of 50)', 'each', 10, 0, 3, 22, 'sup_199', null, 'Shop · cage', {}),
    itm('itm_820', 'ity_6', 'TL-BLD-14', '14" bridge saw blade', 'each', 2, 0, 2, 420, 'sup_200', null, 'Shop · tool wall', { arbor: '50 mm' }),
    itm('itm_821', 'ity_6', 'TL-CORE-138', 'Diamond core bit 1-3/8"', 'each', 4, 0, 2, 85, 'sup_200', null, 'Shop · tool wall', {}),
    itm('itm_822', 'ity_6', 'TL-WHL-OGEE', 'Ogee profile wheel, 3cm', 'each', 1, 0, 1, 380, 'sup_200', 'pbi_69', 'Shop · tool wall', {}),
  );
  const itemById = Object.fromEntries(c.inventory_items.map((i) => [i.id, i]));
  let poNo = 2200; let poId = 2200;
  const po = ({ supplier, job = null, status, ordered, expected = null, lines, receipts = [], memo = null }) => {
    const poLines = lines.map(([itemId, qty, received = 0], i) => {
      const it = itemById[itemId];
      return { line_no: i + 1, inventory_item_id: itemId, price_book_item_id: it.price_book_item_id, description: it.name, qty, unit: it.unit, rate: it.unit_cost, amount: r2(qty * it.unit_cost), qty_received: received };
    });
    const total = r2(poLines.reduce((s, l) => s + l.amount, 0));
    const recs = receipts.map(([d, lineNos]) => ({ received_on: day(d), lines: lineNos.map(([n, qty]) => ({ line_no: n, inventory_item_id: poLines[n - 1].inventory_item_id, description: poLines[n - 1].description, qty })) }));
    for (const r of recs) for (const l of r.lines) itemById[l.inventory_item_id].last_received_at = daysAgo(receipts.find(([d]) => day(d) === r.received_on)[0]);
    const lastAt = receipts.length ? daysAgo(Math.min(...receipts.map(([d]) => d))) : daysAgo(ordered);
    c.purchase_orders.push({ ...base(`po_${++poId}`, daysAgo(ordered)), updated_at: lastAt, po_number: `PO-${++poNo}`, supplier_id: supplier, job_id: job,
      status, order_date: day(ordered), expected_date: expected === null ? null : day(expected), payment_term_id: null, ship_to: 'Cave Creek Stone Co. · 6250 E Cave Creek Rd, Cave Creek AZ 85331',
      lines: poLines, subtotal: total, tax_total: 0, total, receipts: recs, received_date: status === 'received' ? recs.at(-1).received_on : null, erp_ref: null, memo });
  };
  po({ supplier: 'sup_197', status: 'received', ordered: 36, expected: 30, lines: [['itm_802', 10, 10]], receipts: [[30, [[1, 10]]]], memo: 'Quarterly Polar White restock' });
  po({ supplier: 'sup_197', job: 'job_3015', status: 'received', ordered: 19, expected: 12, lines: [['itm_801', 8, 8]], receipts: [[12, [[1, 8]]]], memo: 'Grayhawk Lot 22 – 8 slabs, hold lot CQ-24-0918' });
  po({ supplier: 'sup_199', status: 'partially_received', ordered: 14, expected: 7, lines: [['itm_810', 6, 6], ['itm_811', 4, 0], ['itm_819', 4, 4]], receipts: [[7, [[1, 6], [3, 4]]]], memo: 'Double bowls backordered until next week' });
  po({ supplier: 'sup_198', job: 'job_3016', status: 'sent', ordered: 5, expected: -3, lines: [['itm_804', 3]], memo: 'Studio Mesa – designer approved slabs RR-QZ-311 at the yard' });
  po({ supplier: 'sup_196', status: 'sent', ordered: 3, expected: -6, lines: [['itm_803', 6], ['itm_805', 4]] });
  po({ supplier: 'sup_200', status: 'draft', ordered: 1, lines: [['itm_820', 2], ['itm_821', 4], ['itm_818', 6]], memo: 'Blades are running low – confirm pricing before sending' });
  po({ supplier: 'sup_199', status: 'cancelled', ordered: 24, expected: 17, lines: [['itm_813', 2]], memo: 'Customer switched to an undermount' });
  for (const it of c.inventory_items) {
    it.on_order = r2(c.purchase_orders.filter((p) => ['sent', 'partially_received'].includes(p.status)).flatMap((p) => p.lines)
      .filter((l) => l.inventory_item_id === it.id).reduce((s, l) => s + Math.max(0, l.qty - l.qty_received), 0));
    if (it.last_received_at) it.updated_at = it.last_received_at;
  }
  // ---- contracts with milestone schedules (QXM → QuickBooks). erp_ref = the QBO record Refold created.
  const qbo = (type, id, d, doc = null) => ({ system: 'quickbooks', type, id: String(id), doc_number: doc, url: null, synced_at: daysAgo(d, -1) });
  for (const [poId, qboId, d] of [['po_2201', 871, 36], ['po_2202', 884, 19], ['po_2203', 902, 14]]) {
    const p = c.purchase_orders.find((x) => x.id === poId);
    p.erp_ref = qbo('PurchaseOrder', qboId, d, p.po_number);
  }
  let ctrNo = 1100; let ctrId = 1100; let msId = 0; let qboInv = 3300;
  const contract = ({ jobId, status, created, signed = null, schedule, estimate = null, memo = null }) => {
    const j = c.jobs.find((x) => x.id === jobId);
    const cu = c.customers.find((x) => x.id === j.customer_id);
    const lines = j.estimate_lines.map((l) => ({ ...l }));
    const sum = r2(lines.reduce((a, l) => a + l.amount, 0));
    const diff = r2(j.contract_amount - sum);
    if (Math.abs(diff) > 0.004) lines.push({ line_no: lines.length + 1, price_book_item_id: null, description: diff < 0 ? 'Package pricing adjustment' : 'Site access & handling', qty: 1, unit: 'each', rate: diff, amount: diff });
    const total = j.contract_amount;
    const stamps = [daysAgo(created)];
    const id = `ctr_${++ctrId}`; const number = `CTR-${++ctrNo}`;
    const milestones = schedule.map(([name, pct, st, d], i) => {
      const done = st !== 'pending';
      if (done) stamps.push(daysAgo(d));
      const ref = st === 'invoiced' ? qbo('Invoice', ++qboInv, d) : null;
      if (ref) stamps.push(ref.synced_at);
      return { id: `ms_${++msId}`, seq: i + 1, name, basis: 'pct', pct, amount: r2(total * pct / 100), status: st, due_date: null, completed_at: done ? daysAgo(d) : null, erp_ref: ref };
    });
    const signer = signed !== null ? [cu.contact.first_name, cu.contact.last_name].join(' ') : null;
    const erp = estimate ? qbo('Estimate', estimate, signed ?? created, number) : null;
    if (signed !== null) stamps.push(daysAgo(signed));
    if (erp) stamps.push(erp.synced_at);
    c.contracts.push({ ...base(id, daysAgo(created)), updated_at: stamps.sort().at(-1), contract_number: number, job_id: jobId, customer_id: j.customer_id, title: j.job_name,
      status, signed_at: signed !== null ? daysAgo(signed) : null, signed_by: signer, tax_code_id: null, lines, subtotal: total, tax_total: 0, total, milestones, erp_ref: erp, memo });
    const tl = db.timelines[jobId];
    if (signed !== null) tl.push({ at: daysAgo(signed), type: 'contract_signed', message: `Contract ${number} signed by ${signer} for $${total.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, ref: id });
    for (const m of milestones) if (m.completed_at) tl.push({ at: m.completed_at, type: 'milestone_completed', message: `Milestone "${m.name}" completed on ${number}: $${m.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} ready to invoice`, ref: id });
    tl.sort((x, y) => x.at.localeCompare(y.at));
  };
  const two = (dep, depAt, inst, instAt) => [['Deposit on signing', 50, dep, depAt], ['Install complete', 50, inst, instAt]];
  const three = (dep, depAt, tmpl, tmplAt, inst, instAt) => [['Deposit on signing', 50, dep, depAt], ['Templating complete', 25, tmpl, tmplAt], ['Install complete', 25, inst, instAt]];
  contract({ jobId: 'job_3009', status: 'complete', created: 150, signed: 148, estimate: 1201, schedule: two('invoiced', 148, 'invoiced', 108) });
  contract({ jobId: 'job_3010', status: 'complete', created: 118, signed: 117, estimate: 1208, schedule: three('invoiced', 117, 'invoiced', 101, 'invoiced', 78), memo: 'Builder draw schedule' });
  contract({ jobId: 'job_3012', status: 'signed', created: 70, signed: 69, estimate: 1215, schedule: two('invoiced', 69, 'pending') });
  contract({ jobId: 'job_3015', status: 'signed', created: 22, signed: 21, estimate: 1222, schedule: three('invoiced', 21, 'completed', 3, 'pending'), memo: 'Templating milestone done – not yet invoiced in QuickBooks' });
  contract({ jobId: 'job_3016', status: 'signed', created: 15, signed: 14, estimate: 1226, schedule: two('invoiced', 14, 'pending') });
  contract({ jobId: 'job_3017', status: 'signed', created: 10, signed: 9, schedule: two('completed', 9, 'pending'), memo: 'Signed – not pushed to QuickBooks yet' });
  contract({ jobId: 'job_3018', status: 'sent', created: 3, schedule: two('pending', null, 'pending'), memo: 'Sent for e-signature' });
  contract({ jobId: 'job_3020', status: 'draft', created: 6, schedule: three('pending', null, 'pending', null, 'pending'), memo: 'Waiting on slab selection before sending' });
  contract({ jobId: 'job_3011', status: 'sent', created: 4, schedule: two('pending', null, 'pending'), memo: 'Sent for e-signature' });
  contract({ jobId: 'job_3013', status: 'sent', created: 3, schedule: three('pending', null, 'pending', null, 'pending'), memo: 'Revised after breakroom layout change – sent for signature' });
  contract({ jobId: 'job_3014', status: 'sent', created: 2, schedule: two('pending', null, 'pending'), memo: 'Three rental units, one contract – sent to property manager for signature' });
  contract({ jobId: 'job_3019', status: 'draft', created: 1, schedule: two('pending', null, 'pending'), memo: 'Ready to send once the vanity edge profile is confirmed' });
  contract({ jobId: 'job_3021', status: 'sent', created: 4, schedule: two('pending', null, 'pending'), memo: 'Sent to Grayhawk purchasing for signature' });
  contract({ jobId: 'job_3022', status: 'sent', created: 3, schedule: three('pending', null, 'pending', null, 'pending'), memo: 'Sent to designer and homeowner for e-signature' });
  contract({ jobId: 'job_3023', status: 'sent', created: 3, schedule: two('pending', null, 'pending'), memo: 'Net invoicing via property manager' });
  contract({ jobId: 'job_3024', status: 'sent', created: 1, schedule: two('pending', null, 'pending'), memo: 'Sent for e-signature' });
  contract({ jobId: 'job_3025', status: 'draft', created: 2, schedule: three('pending', null, 'pending', null, 'pending'), memo: 'Final slab hold pending – send once the yard confirms' });
  db.counters.ctr = Math.max(db.counters.ctr, ctrId); db.counters.ctr_no = Math.max(db.counters.ctr_no, ctrNo); db.counters.ms = Math.max(db.counters.ms, msId);

  db.timelines.job_3015.push({ at: daysAgo(12), type: 'material_received', message: 'Material received on PO-2202: 8 × Calacatta Lusso Quartz 3cm slab', ref: 'po_2202' });
  db.timelines.job_3015.sort((x, y) => x.at.localeCompare(y.at));

  db.counters.jin = Math.max(db.counters.jin, jin);
  db.counters.jpy = Math.max(db.counters.jpy, jpy);
  db.counters.inv_no = Math.max(db.counters.inv_no, invNo);

  return db;
}
