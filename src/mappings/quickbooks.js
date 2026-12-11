// QuickBooks Online (v3 API objects) -> QXM mock objects.
// This is the reference mapping for the Refold workflow: each function takes one QBO
// record exactly as the QBO API returns it and gives the body to send to QXM.

export const qbo = (id) => (id === undefined || id === null || id === '' ? undefined : `QBO-${id}`);

const addr = (a) => (a ? {
  line1: a.Line1 ?? null,
  line2: a.Line2 ?? null,
  city: a.City ?? null,
  state: a.CountrySubDivisionCode ?? null,
  zip: a.PostalCode ?? null,
  country: a.Country ?? 'US',
} : null);

const meta = (r) => ({ external_id: qbo(r.Id), external_sync_token: String(r.SyncToken ?? '0'), source: 'quickbooks' });

// QBO Term -> payment_term
export function mapTerm(t) {
  return { ...meta(t), name: t.Name, due_days: t.DueDays ?? 0, discount_pct: t.DiscountPercent ?? 0, discount_days: t.DiscountDays ?? 0, active: t.Active !== false };
}

// QBO TaxCode (+ its TaxRates) -> tax_code. QBO keeps the % on TaxRate, so we sum the rates in the group.
export function mapTaxCode(tc, ratesById) {
  const rateIds = tc.SalesTaxRateList?.TaxRateDetail?.map((d) => d.TaxRateRef.value) ?? [];
  const rate = rateIds.reduce((s, id) => s + (ratesById[id]?.RateValue ?? 0), 0);
  return {
    ...meta(tc),
    code: tc.Id === 'NON' ? 'NON' : tc.Name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 16),
    name: tc.Description || tc.Name,
    rate_pct: Math.round(rate * 1000) / 1000,
    taxable: tc.Taxable !== false,
    active: tc.Active !== false,
  };
}

// QBO Vendor -> supplier
export function mapVendor(v) {
  return {
    ...meta(v),
    name: v.DisplayName,
    contact: { first_name: v.GivenName ?? null, last_name: v.FamilyName ?? null, email: v.PrimaryEmailAddr?.Address ?? null, phone: v.PrimaryPhone?.FreeFormNumber ?? null },
    address: addr(v.BillAddr),
    account_number: v.AcctNum ?? null,
    payment_term_external_id: qbo(v.TermRef?.value) ?? null,
    active: v.Active !== false,
  };
}

// QBO Item -> price_book_item. QBO has no "category" or "unit", so we derive them:
// category from the SKU prefix, unit from "(per sqft)" style hints in the description.
const SKU_CATEGORY = { MAT: 'material', FAB: 'fabrication', EDG: 'edge_profile', CUT: 'cutout', INS: 'install', ACC: 'accessory' };
export const isDepositItem = (item) => /^DEP-/i.test(item?.Sku ?? '') || item?.Id === '29';

export function mapItem(i) {
  if (isDepositItem(i) || i.Type === 'Category') return null; // deposits are not price book items
  const prefix = (i.Sku ?? '').split('-')[0].toUpperCase();
  const unit = (i.Description ?? '').match(/\(per (sqft|lf|each|slab|hour)\)/i)?.[1]?.toLowerCase() ?? 'each';
  return {
    ...meta(i),
    sku: i.Sku ?? null,
    name: i.Name,
    description: (i.Description ?? '').replace(/\s*\(per [a-z]+\)\s*$/i, '') || null,
    category: SKU_CATEGORY[prefix] ?? (i.Type === 'Service' ? 'fabrication' : 'material'),
    unit,
    unit_price: i.UnitPrice ?? 0,
    cost: i.PurchaseCost ?? null,
    taxable: !!i.Taxable,
    preferred_supplier_external_id: qbo(i.PrefVendorRef?.value) ?? null,
    active: i.Active !== false,
  };
}

// QBO Customer (Job=false) -> customer. QBO has no customer type here, so infer it.
export function inferCustomerType(c) {
  const name = `${c.CompanyName ?? ''} ${c.DisplayName ?? ''}`;
  if (!c.CompanyName) return 'homeowner';
  if (/builder|homes|construction|contract/i.test(name)) return 'builder';
  if (/kitchen|bath|cabinet|showroom/i.test(name)) return 'dealer';
  if (/design|interior/i.test(name)) return 'designer';
  return 'commercial';
}

export function mapCustomer(c) {
  if (c.Job) return null; // sub-customers become jobs
  return {
    ...meta(c),
    customer_type: inferCustomerType(c),
    display_name: c.DisplayName,
    company_name: c.CompanyName ?? null,
    contact: { first_name: c.GivenName ?? null, last_name: c.FamilyName ?? null, email: c.PrimaryEmailAddr?.Address ?? null, phone: c.PrimaryPhone?.FreeFormNumber ?? null },
    billing_address: addr(c.BillAddr),
    payment_term_external_id: qbo(c.SalesTermRef?.value) ?? null,
    tax_code_external_id: qbo(c.DefaultTaxCodeRef?.value) ?? null,
    tax_exempt: c.Taxable === false,
    notes: c.Notes ?? null,
    active: c.Active !== false,
  };
}

// QBO sub-customer (Job=true) -> job. Status is owned by QXM, so we never send it.
export function mapJob(c, { depositPct = 50 } = {}) {
  if (!c.Job) return null;
  return {
    ...meta(c),
    customer_external_id: qbo(c.ParentRef?.value),
    job_name: c.DisplayName,
    site_address: addr(c.ShipAddr ?? c.BillAddr),
    deposit_required_pct: depositPct,
    notes: c.Notes ?? null,
  };
}

const customField = (txn, name) => txn.CustomField?.find((f) => f.Name?.toLowerCase() === name.toLowerCase())?.StringValue;

// "Contract Value" custom field on the deposit invoice -> job.contract_amount
export function invoiceContractValue(inv) {
  const v = customField(inv, 'Contract Value');
  return v ? Number(String(v).replace(/[$,]/g, '')) : null;
}

// QBO Invoice -> job_invoice. The QBO CustomerRef is the sub-customer, i.e. the QXM job.
export function mapInvoice(inv, itemsById = {}) {
  const type = (customField(inv, 'Invoice Type') ?? 'Progress').toLowerCase();
  return {
    ...meta(inv),
    invoice_number: inv.DocNumber,
    job_external_id: qbo(inv.CustomerRef?.value),
    invoice_type: ['deposit', 'progress', 'final'].includes(type) ? type : 'progress',
    issue_date: inv.TxnDate,
    due_date: inv.DueDate ?? null,
    payment_term_external_id: qbo(inv.SalesTermRef?.value) ?? null,
    tax_code_external_id: qbo(inv.TxnTaxDetail?.TxnTaxCodeRef?.value) ?? null,
    lines: (inv.Line ?? []).filter((l) => l.DetailType === 'SalesItemLineDetail').map((l) => {
      const d = l.SalesItemLineDetail;
      const itemId = d.ItemRef?.value;
      const linkItem = itemId && !isDepositItem(itemsById[itemId] ?? { Id: itemId });
      return {
        description: l.Description ?? d.ItemRef?.name ?? '',
        qty: d.Qty ?? 1,
        rate: d.UnitPrice ?? l.Amount,
        amount: l.Amount,
        ...(linkItem ? { price_book_item_external_id: qbo(itemId) } : {}),
      };
    }),
    tax_total: inv.TxnTaxDetail?.TotalTax ?? 0,
    total: inv.TotalAmt,
    memo: inv.CustomerMemo?.value ?? null,
  };
}

// QBO Payment -> one job_payment per invoice it is applied to.
const METHOD = { cash: 'cash', check: 'check', cheque: 'check', 'credit card': 'card', visa: 'card', mastercard: 'card', amex: 'card', ach: 'ach', 'bank transfer': 'ach', eft: 'ach' };

export function mapPayment(p) {
  const applied = (p.Line ?? []).flatMap((line) => (line.LinkedTxn ?? []).filter((t) => t.TxnType === 'Invoice').map((t) => ({ amount: line.Amount, invoiceId: t.TxnId })));
  return applied.map((a, i) => ({
    external_id: applied.length > 1 ? `QBO-${p.Id}-${i + 1}` : qbo(p.Id),
    external_sync_token: String(p.SyncToken ?? '0'),
    source: 'quickbooks',
    job_invoice_external_id: qbo(a.invoiceId),
    amount: a.amount,
    paid_on: p.TxnDate,
    method: METHOD[(p.PaymentMethodRef?.name ?? '').toLowerCase()] ?? 'other',
    reference: p.PaymentRefNum ?? null,
  }));
}
