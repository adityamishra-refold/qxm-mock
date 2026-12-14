// Webhook guide served at /webhooks.md (add ?download=1 to save it). Generated so the base URL is always right.
export function buildWebhookDocs(baseUrl) {
  const j = (v) => '```json\n' + JSON.stringify(v, null, 2) + '\n```';
  const envelope = (event, data) => ({ id: 'evt_3f9a1c2b7d4e', event, tenant_id: 'ten_cavecreek', created_at: '2026-12-13T17:42:08.311Z', data });
  const qbo = (type, id) => ({ system: 'quickbooks', type, id, doc_number: null, url: null, synced_at: '2026-11-22T09:14:02.000Z' });

  const milestone = { id: 'ms_9', seq: 2, name: 'Templating complete', basis: 'pct', pct: 25, amount: 5350, status: 'completed', due_date: null, completed_at: '2026-12-13T17:42:08.290Z', erp_ref: null };
  const contract = {
    id: 'ctr_1107', external_id: null, external_sync_token: null, source: 'qxm', created_at: '2026-12-10T08:00:00.000Z', updated_at: '2026-12-13T17:42:08.290Z',
    contract_number: 'CTR-1107', job_id: 'job_3018', customer_id: 'cus_103', title: 'Okafor – Outdoor Kitchen', status: 'signed',
    signed_at: '2026-12-13T17:42:08.290Z', signed_by: 'Robert Okafor', tax_code_id: null,
    lines: [
      { line_no: 1, price_book_item_id: 'pbi_64', description: 'Absolute Black Granite 3cm', qty: 46, unit: 'sqft', rate: 62, amount: 2852 },
      { line_no: 2, price_book_item_id: 'pbi_67', description: 'Fabrication – 3cm', qty: 46, unit: 'sqft', rate: 18, amount: 828 },
      '…',
    ],
    subtotal: 7400, tax_total: 0, total: 7400,
    milestones: [
      { id: 'ms_15', seq: 1, name: 'Deposit on signing', basis: 'pct', pct: 50, amount: 3700, status: 'pending', due_date: null, completed_at: null, erp_ref: null },
      { id: 'ms_16', seq: 2, name: 'Install complete', basis: 'pct', pct: 50, amount: 3700, status: 'pending', due_date: null, completed_at: null, erp_ref: null },
    ],
    erp_ref: null, memo: 'Sent for e-signature',
  };
  const poLine = { line_no: 1, inventory_item_id: 'itm_803', price_book_item_id: 'pbi_64', description: 'Absolute Black Granite 3cm slab', qty: 6, unit: 'slab', rate: 1540, amount: 9240, qty_received: 0 };
  const po = {
    id: 'po_2208', external_id: null, external_sync_token: null, source: 'qxm', created_at: '2026-12-13T17:42:08.290Z', updated_at: '2026-12-13T17:42:08.290Z',
    po_number: 'PO-2208', supplier_id: 'sup_196', job_id: null, status: 'sent', order_date: '2026-12-13', expected_date: '2026-12-20',
    payment_term_id: null, ship_to: 'Cave Creek Stone Co. · 6250 E Cave Creek Rd, Cave Creek AZ 85331',
    lines: [poLine], subtotal: 9240, tax_total: 0, total: 9240, receipts: [], received_date: null, erp_ref: null, memo: null,
  };

  return `# QXM Pro sandbox – webhooks

QXM sends an HTTP \`POST\` to your URL when something happens in the sandbox. These events trigger the QXM → QuickBooks workflows in Refold.

Base URL: \`${baseUrl}\`

## Events

| Event | Fires when | \`data\` |
|---|---|---|
| \`contract.signed\` | A contract becomes signed (\`POST /api/v1/contracts/{id}/sign\`, or \`status: "signed"\` on create or update) | The full contract |
| \`milestone.completed\` | A milestone moves out of \`pending\` (\`POST …/milestones/{mid}/complete\`, or a status change on the milestone) | The milestone, \`amount_to_invoice\` and the contract's ids |
| \`purchase_order.created\` | A purchase order is created | The full purchase order |
| \`purchase_order.received\` | Stock is received on a PO (\`POST …/receive\`, or \`status: "received"\`) | The PO number, its new status and the lines received this time |
| \`job.status_changed\` | A job moves to another production status through a QXM rule | \`job_id\`, \`from\`, \`to\`, \`message\` |
| \`job.deposit_paid\` | Deposit payments reach the job's requirement | \`job_id\`, \`paid\`, \`required\` |
| \`<object>.created\` / \`.updated\` / \`.deleted\` | Any record changes, for example \`customer.created\` or \`purchase_order.updated\` | The full record |

Record event names use the singular object name: \`customer\`, \`job\`, \`price_book_item\`, \`supplier\`, \`job_invoice\`, \`job_payment\`, \`payment_term\`, \`tax_code\`, \`inventory_type\`, \`inventory_item\`, \`purchase_order\` and \`contract\`.

Writing a QuickBooks id back with \`erp_ref\` does not fire \`contract.signed\` or \`milestone.completed\` again, so the write-back cannot loop. It does fire \`contract.updated\` or \`purchase_order.updated\`.

## Subscribing

\`\`\`http
POST ${baseUrl}/api/v1/webhooks
Authorization: Bearer <access_token>      (or X-API-Key)
Content-Type: application/json

{
  "url": "https://hooks.example.com/qxm",
  "events": ["contract.signed", "milestone.completed", "purchase_order.created", "purchase_order.received"],
  "secret": "optional – generated if left out"
}
\`\`\`

- \`events\` takes event names, or \`["*"]\` for everything. Leaving it out means \`*\`. Dots, underscores and dashes are interchangeable, so \`contract_signed\` matches \`contract.signed\`.
- The response includes the \`secret\` used to sign deliveries.
- \`GET /api/v1/webhooks\` lists subscriptions and \`DELETE /api/v1/webhooks/{id}\` removes one. You can also manage them on the Developer page of the console.

## Delivery

\`\`\`http
POST https://hooks.example.com/qxm
Content-Type: application/json
X-QXM-Event: milestone.completed
X-QXM-Signature: sha256=5d41402abc4b2a76b9719d911017c592…
\`\`\`

Every delivery has the same envelope:

${j(envelope('milestone.completed', { '…': 'event specific, see below' }))}

- \`id\` is unique per delivery. Use it to ignore duplicates.
- \`tenant_id\` names the QXM account that sent the event. It matches \`tenant.id\` from \`GET /api/v1/me\`, so use \`tenant_id\` as the account identifier path.
- \`X-QXM-Signature\` is \`sha256=\` followed by the hex HMAC-SHA256 of the raw request body, keyed with the subscription's \`secret\`.
- QXM waits up to 5 seconds for a response. Any response counts as delivered.
- Failed deliveries are **not retried** in this sandbox. Every delivery, with its status code, shows on the **API activity** page as \`webhook → <url>\`.

Verifying the signature (Node):

\`\`\`js
import crypto from 'node:crypto';
const expected = 'sha256=' + crypto.createHmac('sha256', SECRET).update(rawBody).digest('hex');
const ok = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(req.headers['x-qxm-signature']));
\`\`\`

## Payloads

### contract.signed

\`data\` is the contract as \`GET /api/v1/contracts/{id}\` returns it. Create the QuickBooks estimate from it, then write its id back:
\`PATCH /api/v1/contracts/{id}\` with \`{"erp_ref": {"type": "Estimate", "id": "1240"}}\`.

${j(envelope('contract.signed', contract))}

### milestone.completed

\`amount_to_invoice\` is the milestone amount. \`contract_erp_ref\` is the QuickBooks estimate created for the contract, or null if it has not been pushed yet. Create the QuickBooks invoice, then write its id back on the milestone:
\`PATCH /api/v1/contracts/{contract_id}/milestones/{milestone.id}\` with \`{"erp_ref": {"type": "Invoice", "id": "3350"}}\`. This also sets the milestone to \`invoiced\`.

${j(envelope('milestone.completed', { contract_id: 'ctr_1104', contract_number: 'CTR-1104', contract_erp_ref: qbo('Estimate', '1222'), job_id: 'job_3015', customer_id: 'cus_101', milestone, amount_to_invoice: 5350 }))}

### purchase_order.created

\`data\` is the purchase order as \`GET /api/v1/purchase-orders/{id}\` returns it. The supplier is \`supplier_id\`. Look it up, or match on its \`external_id\` (the QuickBooks vendor id) if it came from QuickBooks. Write the QuickBooks PO id back with
\`PATCH /api/v1/purchase-orders/{id}\` and \`{"erp_ref": {"type": "PurchaseOrder", "id": "915"}}\`.

${j(envelope('purchase_order.created', po))}

### purchase_order.received

\`lines\` holds only what arrived in this receipt. \`status\` is \`partially_received\` or \`received\`. Fetch the PO for its \`erp_ref\` and full lines.

${j(envelope('purchase_order.received', { purchase_order_id: 'po_2205', po_number: 'PO-2205', status: 'partially_received', lines: [{ line_no: 1, inventory_item_id: 'itm_803', description: 'Absolute Black Granite 3cm slab', qty: 4 }] }))}

### job.status_changed

${j(envelope('job.status_changed', { job_id: 'job_3017', from: 'awaiting_deposit', to: 'ready_to_template', message: 'Deposit received – ready to schedule templating' }))}

### job.deposit_paid

${j(envelope('job.deposit_paid', { job_id: 'job_3017', paid: 6300, required: 6300 }))}

## Triggering events in the sandbox

| Event | How to fire it |
|---|---|
| \`contract.signed\` | Contracts page → open CTR-1107 → **Mark signed**, or \`POST /api/v1/contracts/ctr_1107/sign\` |
| \`milestone.completed\` | Open a signed contract → **Complete** on a pending milestone, or \`POST /api/v1/contracts/{id}/milestones/{mid}/complete\` |
| \`purchase_order.created\` | \`POST /api/v1/purchase-orders\` with \`supplier_id\` and \`lines\` |
| \`purchase_order.received\` | Purchase orders page → open PO-2204 or PO-2205 → **Receive everything outstanding**, or \`POST /api/v1/purchase-orders/{id}/receive\` |

On the hosted sandbox the console buttons need the admin token. API calls made with the sandbox credentials do not.
`;
}
