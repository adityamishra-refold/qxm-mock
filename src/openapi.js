// OpenAPI 3.0 description of the mock QXM API, served at /openapi.json.
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const numb = (description, extra = {}) => ({ type: 'number', description, ...extra });
const bool = (description) => ({ type: 'boolean', description });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const nullable = (s) => ({ ...s, nullable: true });

const common = {
  id: str('QXM id', { readOnly: true }),
  external_id: nullable(str('QuickBooks Online Id, prefixed "QBO-" (e.g. QBO-58). The sync key.', { example: 'QBO-58' })),
  external_sync_token: nullable(str('QuickBooks SyncToken of the version last synced')),
  source: str('Where the record came from', { enum: ['quickbooks', 'qxm'] }),
  created_at: str('ISO-8601', { format: 'date-time', readOnly: true }),
  updated_at: str('ISO-8601', { format: 'date-time', readOnly: true }),
};

const address = { type: 'object', properties: { line1: str('Street'), line2: nullable(str('Suite / unit')), city: str('City'), state: str('State code'), zip: str('ZIP'), country: str('Country code') } };
const contact = { type: 'object', properties: { first_name: str('First name'), last_name: str('Last name'), email: str('Email'), phone: str('Phone') } };

const schemas = {
  Customer: {
    type: 'object', required: ['display_name'], properties: {
      ...common,
      customer_type: str('Kind of customer', { enum: ['builder', 'homeowner', 'designer', 'dealer', 'commercial'] }),
      display_name: str('Name shown in QXM'), company_name: nullable(str('Legal / company name')),
      contact, billing_address: address,
      payment_term_id: nullable(str('QXM payment term id')), payment_term_external_id: str('Write-only alias: QBO Term Id; resolved to payment_term_id', { writeOnly: true }),
      tax_code_id: nullable(str('QXM tax code id')), tax_code_external_id: str('Write-only alias: QBO TaxCode Id', { writeOnly: true }),
      tax_exempt: bool('Tax exempt'), notes: nullable(str('Notes')), active: bool('Active'),
    },
  },
  Job: {
    type: 'object', required: ['job_name', 'customer_id'], properties: {
      ...common,
      customer_id: str('Parent customer (the builder / homeowner)'), customer_external_id: str('Write-only alias: QBO Id of the parent customer', { writeOnly: true }),
      job_name: str('Job name', { example: 'Smith Residence – Kitchen' }), site_address: address,
      status: str('Production status', { enum: ['quoted', 'awaiting_deposit', 'ready_to_template', 'templated', 'fabricating', 'install_scheduled', 'complete'] }),
      deposit_required_pct: numb('Deposit needed before templating, % of contract_amount', { example: 50 }),
      deposit_paid: { ...bool('Set by QXM when deposit payments reach the requirement'), readOnly: true },
      contract_amount: nullable(numb('Total contract value. When empty, the deposit invoice total is the requirement.')),
      template_date: nullable(str('Template date', { format: 'date' })), install_date: nullable(str('Install date', { format: 'date' })),
      notes: nullable(str('Notes')),
    },
  },
  PriceBookItem: {
    type: 'object', required: ['name', 'category'], properties: {
      ...common, sku: str('SKU'), name: str('Name'), description: nullable(str('Description')),
      category: str('Category', { enum: ['material', 'fabrication', 'edge_profile', 'cutout', 'install', 'accessory'] }),
      unit: str('Unit of measure', { enum: ['sqft', 'lf', 'each', 'slab', 'hour'] }),
      unit_price: numb('Sell price per unit'), cost: nullable(numb('Cost per unit')), taxable: bool('Taxable'),
      preferred_supplier_id: nullable(str('Supplier id')), preferred_supplier_external_id: str('Write-only alias: QBO Vendor Id', { writeOnly: true }),
      active: bool('Active'),
    },
  },
  Supplier: {
    type: 'object', required: ['name'], properties: {
      ...common, name: str('Supplier name'), contact, address,
      account_number: nullable(str('Our account number with the supplier')),
      payment_term_id: nullable(str('Payment term id')), payment_term_external_id: str('Write-only alias: QBO Term Id', { writeOnly: true }),
      active: bool('Active'),
    },
  },
  InvoiceLine: {
    type: 'object', properties: {
      line_no: { type: 'integer', readOnly: true }, price_book_item_id: nullable(str('Price book item')),
      price_book_item_external_id: str('Write-only alias: QBO Item Id', { writeOnly: true }),
      description: str('Description'), qty: numb('Quantity'), unit: str('Unit'), rate: numb('Unit rate'), amount: numb('Line amount (qty × rate if omitted)'),
    },
  },
  JobInvoice: {
    type: 'object', required: ['job_id'], properties: {
      ...common, invoice_number: str('Invoice number (auto INV-#### if omitted)'),
      job_id: str('Job'), job_external_id: str('Write-only alias: QBO Id of the sub-customer (job)', { writeOnly: true }),
      customer_id: str('Customer (defaults to the job\'s customer)'),
      invoice_type: str('deposit invoices drive the deposit rule', { enum: ['deposit', 'progress', 'final'] }),
      status: str('Status (paid / partial computed from payments)', { enum: ['draft', 'open', 'partial', 'paid', 'void'] }),
      issue_date: str('Issue date', { format: 'date' }), due_date: nullable(str('Due date', { format: 'date' })),
      payment_term_id: nullable(str('Payment term')), payment_term_external_id: str('Write-only alias: QBO Term Id', { writeOnly: true }),
      tax_code_id: nullable(str('Tax code')), tax_code_external_id: str('Write-only alias: QBO TaxCode Id', { writeOnly: true }),
      lines: { type: 'array', items: ref('InvoiceLine') },
      subtotal: { ...numb('Sum of lines'), readOnly: true }, tax_total: numb('Tax (computed from tax code if omitted)'),
      total: numb('Total (subtotal + tax if omitted)'),
      amount_paid: { ...numb('Sum of job payments'), readOnly: true }, balance_due: { ...numb('total - amount_paid'), readOnly: true },
      memo: nullable(str('Memo')),
    },
  },
  JobPayment: {
    type: 'object', required: ['job_invoice_id', 'amount'], properties: {
      ...common, job_invoice_id: str('Invoice paid'), job_invoice_external_id: str('Write-only alias: QBO Invoice Id', { writeOnly: true }),
      job_id: { ...str('Derived from the invoice'), readOnly: true }, customer_id: str('Derived from the invoice'),
      amount: numb('Amount applied to this invoice'), paid_on: str('Payment date', { format: 'date' }),
      method: str('Method', { enum: ['check', 'card', 'ach', 'cash', 'other'] }), reference: nullable(str('Check # / transaction ref')),
    },
  },
  PaymentTerm: { type: 'object', required: ['name'], properties: { ...common, name: str('Name'), due_days: numb('Days until due'), discount_pct: numb('Early-pay discount %'), discount_days: numb('Discount window (days)'), active: bool('Active') } },
  TaxCode: { type: 'object', required: ['code'], properties: { ...common, code: str('Short code'), name: str('Name'), rate_pct: numb('Combined rate %'), taxable: bool('Taxable'), active: bool('Active') } },
  InventoryType: {
    type: 'object', required: ['name', 'code'], properties: {
      ...common, code: str('Short code', { example: 'SLAB' }), name: str('Name', { example: 'Slabs' }),
      tracking: str('slab = tracked per slab (lot, size); quantity = counted stock', { enum: ['slab', 'quantity'] }),
      unit: str('Default unit for items of this type', { enum: ['sqft', 'lf', 'each', 'slab', 'hour'] }),
      description: nullable(str('Description')), active: bool('Active'),
    },
  },
  InventoryItem: {
    type: 'object', required: ['name', 'inventory_type_id'], properties: {
      ...common, sku: str('SKU'), name: str('Name'),
      inventory_type_id: str('Inventory type'), inventory_type_external_id: str('Write-only alias: QBO Id of the item category', { writeOnly: true }),
      unit: str('Unit of measure', { enum: ['sqft', 'lf', 'each', 'slab', 'hour'] }),
      on_hand: numb('Quantity in stock. Receiving a purchase order adds to it.'),
      committed: numb('Quantity allocated to jobs'),
      available: { ...numb('on_hand - committed'), readOnly: true },
      on_order: { ...numb('Still to arrive on sent / partially received purchase orders'), readOnly: true },
      reorder_point: numb('Low-stock threshold for available'), unit_cost: nullable(numb('Cost per unit')),
      preferred_supplier_id: nullable(str('Supplier id')), preferred_supplier_external_id: str('Write-only alias: QBO Vendor Id', { writeOnly: true }),
      price_book_item_id: nullable(str('Price book item it is sold as')), price_book_item_external_id: str('Write-only alias: QBO Item Id', { writeOnly: true }),
      location: nullable(str('Yard / rack / bay')), attributes: { type: 'object', description: 'Free-form: thickness, size, finish, lot…', additionalProperties: true },
      last_received_at: { ...nullable(str('Last stock receipt', { format: 'date-time' })), readOnly: true }, active: bool('Active'),
    },
  },
  PurchaseOrderLine: {
    type: 'object', properties: {
      line_no: { type: 'integer', readOnly: true },
      inventory_item_id: nullable(str('Inventory item')), inventory_item_external_id: str('Write-only alias: QBO Item Id', { writeOnly: true }),
      price_book_item_id: nullable(str('Price book item')), description: str('Description (defaults to the item name)'),
      qty: numb('Quantity ordered'), qty_received: { ...numb('Quantity received so far'), readOnly: true },
      unit: str('Unit'), rate: numb('Unit cost (defaults to the item unit_cost)'), amount: numb('qty × rate if omitted'),
    },
  },
  PurchaseOrder: {
    type: 'object', required: ['supplier_id'], properties: {
      ...common, po_number: str('PO number (auto PO-#### if omitted)'),
      supplier_id: str('Supplier'), supplier_external_id: str('Write-only alias: QBO Vendor Id', { writeOnly: true }),
      job_id: nullable(str('Job this is a special order for (empty = stock order)')), job_external_id: str('Write-only alias: QBO Id of the sub-customer', { writeOnly: true }),
      status: str('draft → sent → partially_received → received, or cancelled. Received states are computed from qty_received; sending "received" receives everything left.', { enum: ['draft', 'sent', 'partially_received', 'received', 'cancelled'] }),
      order_date: str('Order date', { format: 'date' }), expected_date: nullable(str('Expected delivery', { format: 'date' })),
      received_date: { ...nullable(str('Date fully received', { format: 'date' })), readOnly: true },
      payment_term_id: nullable(str('Payment term')), payment_term_external_id: str('Write-only alias: QBO Term Id', { writeOnly: true }),
      ship_to: nullable(str('Ship-to address')), lines: { type: 'array', items: ref('PurchaseOrderLine') },
      subtotal: { ...numb('Sum of lines'), readOnly: true }, tax_total: numb('Tax'), total: numb('Total (subtotal + tax if omitted)'),
      receipts: { type: 'array', readOnly: true, items: { type: 'object', properties: { received_on: str('Date', { format: 'date' }), lines: { type: 'array', items: { type: 'object', properties: { line_no: { type: 'integer' }, inventory_item_id: str('Item'), description: str('Description'), qty: numb('Quantity') } } } } } },
      memo: nullable(str('Memo')),
    },
  },
  TimelineEntry: { type: 'object', properties: { at: str('When', { format: 'date-time' }), type: str('Entry type', { enum: ['created', 'status_change', 'invoice', 'payment', 'deposit_met', 'deposit_reversed', 'material_received'] }), from: nullable(str('Previous status')), to: nullable(str('New status')), message: str('Human readable'), ref: nullable(str('Related record id')) } },
  Error: { type: 'object', properties: { error: { type: 'object', properties: { code: str('Machine code'), message: str('Message'), details: { type: 'object', nullable: true } } } } },
  UpsertResult: { type: 'object', properties: { result: str('What happened', { enum: ['created', 'updated', 'unchanged'] }), warnings: { type: 'array', items: { type: 'string' } } } },
  BulkResult: {
    type: 'object', properties: {
      object: str('Object'),
      summary: { type: 'object', properties: { created: { type: 'integer' }, updated: { type: 'integer' }, unchanged: { type: 'integer' }, failed: { type: 'integer' } } },
      results: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, result: str('created | updated | unchanged | failed'), id: str('QXM id'), external_id: str('QBO id'), error: ref('Error') } } },
    },
  },
};

const OBJECTS = [
  ['customers', 'Customer', 'Customers'],
  ['jobs', 'Job', 'Jobs'],
  ['price-book-items', 'PriceBookItem', 'Price book'],
  ['suppliers', 'Supplier', 'Suppliers'],
  ['job-invoices', 'JobInvoice', 'Job invoices'],
  ['job-payments', 'JobPayment', 'Job payments'],
  ['payment-terms', 'PaymentTerm', 'Payment terms'],
  ['tax-codes', 'TaxCode', 'Tax codes'],
  ['inventory-types', 'InventoryType', 'Inventory types'],
  ['inventory-items', 'InventoryItem', 'Inventory items'],
  ['purchase-orders', 'PurchaseOrder', 'Purchase orders'],
];

const errors = {
  401: { description: 'Missing or invalid credentials', content: { 'application/json': { schema: ref('Error') } } },
  404: { description: 'Not found', content: { 'application/json': { schema: ref('Error') } } },
  422: { description: 'Validation error or unresolved reference', content: { 'application/json': { schema: ref('Error') } } },
  429: { description: 'Rate limited (when enabled in mock settings)', content: { 'application/json': { schema: ref('Error') } } },
  503: { description: 'Injected outage (when enabled in mock settings)', content: { 'application/json': { schema: ref('Error') } } },
};
const json = (schema) => ({ content: { 'application/json': { schema } } });
const one = (s) => ({ type: 'object', properties: { data: ref(s) } });
const listParams = [
  { name: 'updated_since', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'Only records updated after this time' },
  { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
  { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } },
  { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Text search' },
  { name: 'external_id', in: 'query', schema: { type: 'string' }, description: 'Filter by QBO id' },
  { name: 'sort', in: 'query', schema: { type: 'string', default: '-updated_at' }, description: 'Field, prefix with - for descending' },
];

export function buildOpenApi(serverUrl) {
  const paths = {};
  for (const [slug, schema, tag] of OBJECTS) {
    paths[`/api/v1/${slug}`] = {
      get: { tags: [tag], summary: `List ${tag.toLowerCase()}`, parameters: listParams, responses: { 200: { description: 'Page of records', ...json({ type: 'object', properties: { data: { type: 'array', items: ref(schema) }, page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, has_more: { type: 'boolean' }, next_page: { type: 'integer', nullable: true } } }) }, ...errors } },
      post: { tags: [tag], summary: `Create a ${schema}`, requestBody: json(ref(schema)), responses: { 201: { description: 'Created', ...json(one(schema)) }, 409: { description: 'external_id already used' }, ...errors } },
    };
    paths[`/api/v1/${slug}/{id}`] = {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      get: { tags: [tag], summary: `Get a ${schema}`, responses: { 200: { description: 'Record', ...json(one(schema)) }, ...errors } },
      patch: { tags: [tag], summary: `Update a ${schema}`, requestBody: json(ref(schema)), responses: { 200: { description: 'Updated', ...json(one(schema)) }, ...errors } },
      delete: { tags: [tag], summary: `Delete a ${schema}`, responses: { 204: { description: 'Deleted' }, 409: { description: 'Still referenced by other records' }, ...errors } },
    };
    paths[`/api/v1/${slug}/external/{qbo_id}`] = {
      parameters: [{ name: 'qbo_id', in: 'path', required: true, schema: { type: 'string' }, description: 'QBO Id, with or without the QBO- prefix' }],
      get: { tags: [tag], summary: `Get a ${schema} by QBO id`, responses: { 200: { description: 'Record', ...json(one(schema)) }, ...errors } },
      put: { tags: [tag], summary: `Upsert a ${schema} by QBO id (idempotent)`, description: 'Creates the record if the QBO id is new, updates it if it changed, and returns result "unchanged" when the payload matches what is stored. Header X-Upsert-Result carries the same value.', requestBody: json(ref(schema)), responses: { 200: { description: 'Updated or unchanged', ...json({ allOf: [one(schema), ref('UpsertResult')] }) }, 201: { description: 'Created', ...json({ allOf: [one(schema), ref('UpsertResult')] }) }, ...errors } },
    };
    paths[`/api/v1/${slug}/bulk`] = {
      post: { tags: [tag], summary: `Bulk upsert ${tag.toLowerCase()} (initial load)`, description: 'Up to 500 records. Records with external_id are upserted on it, so re-running never duplicates. Partial failures return 207.', requestBody: json({ type: 'object', properties: { records: { type: 'array', items: ref(schema) } } }), responses: { 200: { description: 'All records processed', ...json(ref('BulkResult')) }, 207: { description: 'Some records failed', ...json(ref('BulkResult')) }, ...errors } },
    };
  }
  paths['/api/v1/jobs/{id}/timeline'] = {
    get: { tags: ['Jobs'], summary: 'Job status history', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Timeline, oldest first', ...json({ type: 'object', properties: { job_id: { type: 'string' }, status: { type: 'string' }, deposit_paid: { type: 'boolean' }, data: { type: 'array', items: ref('TimelineEntry') } } }) }, ...errors } },
  };
  paths['/api/v1/inventory-items'].get.parameters = [...listParams,
    { name: 'inventory_type_id', in: 'query', schema: { type: 'string' }, description: 'Only items of this type' },
    { name: 'low_stock', in: 'query', schema: { type: 'boolean' }, description: 'Only items whose available quantity is at or below reorder_point' }];
  paths['/api/v1/purchase-orders'].get.parameters = [...listParams,
    { name: 'status', in: 'query', schema: { type: 'string', enum: ['draft', 'sent', 'partially_received', 'received', 'cancelled'] } },
    { name: 'supplier_id', in: 'query', schema: { type: 'string' } }];
  paths['/api/v1/purchase-orders/{id}/receive'] = {
    post: {
      tags: ['Purchase orders'], summary: 'Receive stock on a purchase order',
      description: 'Adds the received quantities to each inventory item\'s on_hand and updates the PO status. Send no lines to receive everything still outstanding.',
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      requestBody: json({ type: 'object', properties: { received_on: str('Date', { format: 'date' }), lines: { type: 'array', items: { type: 'object', required: ['line_no'], properties: { line_no: { type: 'integer' }, qty: numb('Quantity (defaults to what is outstanding)') } } } } }),
      responses: { 200: { description: 'Received', ...json({ type: 'object', properties: { data: ref('PurchaseOrder'), result: { type: 'string' }, receipt: { type: 'object' } } }) }, ...errors },
    },
  };
  paths['/api/v1/me'] = { get: { tags: ['Account'], summary: 'Who am I (use as the connector identity endpoint)', responses: { 200: { description: 'Tenant and subject', ...json({ type: 'object', properties: { tenant: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } }, subject: { type: 'string' }, auth: { type: 'string' } } }) }, ...errors } } };
  paths['/api/v1/webhooks'] = {
    get: { tags: ['Webhooks'], summary: 'List webhook subscriptions', responses: { 200: { description: 'Subscriptions' } } },
    post: { tags: ['Webhooks'], summary: 'Subscribe a URL to events (e.g. job.status_changed, job.deposit_paid, purchase_order.received, customer.created, *)', requestBody: json({ type: 'object', required: ['url'], properties: { url: { type: 'string' }, events: { type: 'array', items: { type: 'string' } }, secret: { type: 'string' } } }), responses: { 201: { description: 'Created' } } },
  };
  paths['/api/v1/webhooks/{id}'] = { delete: { tags: ['Webhooks'], summary: 'Delete a subscription', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 204: { description: 'Deleted' } } } };
  paths['/oauth/token'] = {
    post: {
      tags: ['Auth'], summary: 'Get an access token', security: [],
      description: 'grant_type=client_credentials (client_id + client_secret, in the body or HTTP Basic), grant_type=password (username + password, like the real QXM API) or grant_type=refresh_token.',
      requestBody: { content: { 'application/x-www-form-urlencoded': { schema: { type: 'object', properties: { grant_type: { type: 'string', enum: ['client_credentials', 'password', 'refresh_token'] }, client_id: { type: 'string' }, client_secret: { type: 'string' }, username: { type: 'string' }, password: { type: 'string' }, refresh_token: { type: 'string' } } } }, 'application/json': { schema: { type: 'object' } } } },
      responses: { 200: { description: 'Token', ...json({ type: 'object', properties: { access_token: { type: 'string' }, token_type: { type: 'string' }, expires_in: { type: 'integer' }, refresh_token: { type: 'string' }, scope: { type: 'string' } } }) }, 400: { description: 'invalid_grant / unsupported_grant_type' }, 401: { description: 'invalid_client' } },
    },
  };

  return {
    openapi: '3.0.3',
    info: {
      title: 'QXM Pro API (mock sandbox)',
      version: '1.0.0-mock',
      description: 'A mock of the QXM Pro API for demoing a QuickBooks Online → QXM sync. Not the real QXM API. Every object carries external_id (QBO Id), external_sync_token and source.',
    },
    servers: [{ url: serverUrl }],
    security: [{ oauth2: [] }, { apiKey: [] }],
    components: {
      securitySchemes: {
        oauth2: { type: 'oauth2', flows: { clientCredentials: { tokenUrl: '/oauth/token', scopes: {} }, password: { tokenUrl: '/oauth/token', scopes: {} } } },
        apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
      },
      schemas,
    },
    paths,
  };
}

// Minimal YAML emitter for the spec (JSON-compatible subset: strings are always double-quoted).
export function toYaml(value, indent = 0) {
  const pad = '  '.repeat(indent);
  const key = (k) => (/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(k) && !/^(true|false|null|yes|no|on|off|y|n)$/i.test(k) ? k : JSON.stringify(k));
  const scalar = (v) => (v === null || v === undefined ? 'null' : typeof v === 'string' ? JSON.stringify(v) : String(v));
  const isEmpty = (v) => (Array.isArray(v) ? v.length === 0 : v && typeof v === 'object' && Object.keys(v).length === 0);
  const inline = (v) => (Array.isArray(v) ? '[]' : '{}');
  if (Array.isArray(value)) {
    return value.map((v) => {
      if (v && typeof v === 'object' && !isEmpty(v)) {
        const body = toYaml(v, indent + 1).replace(/^\s+/, '');
        return `${pad}- ${body}`;
      }
      return `${pad}- ${v && typeof v === 'object' ? inline(v) : scalar(v)}`;
    }).join('\n');
  }
  return Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => {
    if (v && typeof v === 'object') {
      if (isEmpty(v)) return `${pad}${key(k)}: ${inline(v)}`;
      return `${pad}${key(k)}:\n${toYaml(v, indent + 1)}`;
    }
    return `${pad}${key(k)}: ${scalar(v)}`;
  }).join('\n');
}
