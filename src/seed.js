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

  db.counters.jin = Math.max(db.counters.jin, jin);
  db.counters.jpy = Math.max(db.counters.jpy, jpy);
  db.counters.inv_no = Math.max(db.counters.inv_no, invNo);

  return db;
}
