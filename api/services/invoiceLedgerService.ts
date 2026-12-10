/**
 * Invoice ledger — WiseCP-class AR on top of wallet-prepaid billing.
 *
 * Wallets / payment_transactions remain the source of truth for VPS hourly
 * (and volume/egress) billing. This service only mutates billing_invoices,
 * billing_invoice_line_items, and billing_invoice_payments. Recording a
 * payment here never credits or debits an org wallet.
 */

import type { PoolClient } from 'pg';
import { query, transaction } from '../lib/database.js';
import { config } from '../config/index.js';
import { InvoiceService, type InvoiceData, type InvoiceItem } from './invoiceService.js';

export const INVOICE_STATUSES = [
  'draft',
  'issued',
  'partial',
  'paid',
  'cancelled',
  'overdue',
] as const;

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_PAYMENT_METHODS = [
  'wallet',
  'paypal',
  'payram',
  'manual',
  'credit',
  'bank',
  'other',
] as const;

export type InvoicePaymentMethod = (typeof INVOICE_PAYMENT_METHODS)[number];

export class InvoiceLedgerError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = 'INVOICE_LEDGER_ERROR') {
    super(message);
    this.name = 'InvoiceLedgerError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface LedgerLineInput {
  quantity: number;
  unitPrice: number;
  tax: number;
  discount: number;
}

export interface InvoiceTotals {
  subtotal: number;
  lineDiscountTotal: number;
  lineTaxTotal: number;
  discountAmount: number;
  taxRate: number;
  headerTax: number;
  taxAmount: number;
  total: number;
}

export interface InvoiceLineItem {
  id: string;
  invoiceId: string;
  organizationId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  tax: number;
  discount: number;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface InvoicePayment {
  id: string;
  invoiceId: string;
  organizationId: string;
  amount: number;
  method: InvoicePaymentMethod;
  reference: string | null;
  notes: string | null;
  recordedBy: string | null;
  paymentTransactionId: string | null;
  paidAt: Date;
  createdAt: Date;
}

export interface AdminInvoice {
  id: string;
  organizationId: string;
  organizationName: string | null;
  invoiceNumber: string;
  htmlContent: string;
  data: Record<string, unknown>;
  currency: string;
  dueDate: Date | null;
  status: InvoiceStatus;
  taxRate: number;
  discountAmount: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  notes: string | null;
  issuedAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  lineItems: InvoiceLineItem[];
  payments: InvoicePayment[];
}

export interface UpdateInvoicePatch {
  dueDate?: Date | null;
  taxRate?: number;
  discountAmount?: number;
  status?: InvoiceStatus;
  notes?: string | null;
}

export interface LineItemWrite {
  description: string;
  quantity: number;
  unitPrice: number;
  tax?: number;
  discount?: number;
}

export interface RecordPaymentInput {
  amount: number;
  method: InvoicePaymentMethod;
  reference?: string | null;
  notes?: string | null;
  recordedBy?: string | null;
  paymentTransactionId?: string | null;
  paidAt?: Date;
}

type Queryable = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number }>;
};

const MONEY_EPS = 1e-9;

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Number(value.toFixed(6));
}

export function asMoney(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return roundMoney(value);
  const parsed = parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? roundMoney(parsed) : fallback;
}

export function isInvoiceStatus(value: unknown): value is InvoiceStatus {
  return typeof value === 'string' && (INVOICE_STATUSES as readonly string[]).includes(value);
}

export function isInvoicePaymentMethod(value: unknown): value is InvoicePaymentMethod {
  return typeof value === 'string' && (INVOICE_PAYMENT_METHODS as readonly string[]).includes(value);
}

/**
 * Line extension is qty × unit price. Header tax is applied to
 * (subtotal − line discounts − header discount). Line tax is additive.
 */
export function computeInvoiceTotals(
  lines: LedgerLineInput[],
  taxRate: number,
  discountAmount: number,
): InvoiceTotals {
  const subtotal = roundMoney(
    lines.reduce((sum, line) => sum + asMoney(line.quantity) * asMoney(line.unitPrice), 0),
  );
  const lineDiscountTotal = roundMoney(
    lines.reduce((sum, line) => sum + Math.max(0, asMoney(line.discount)), 0),
  );
  const lineTaxTotal = roundMoney(
    lines.reduce((sum, line) => sum + Math.max(0, asMoney(line.tax)), 0),
  );
  const headerDiscount = roundMoney(Math.max(0, asMoney(discountAmount)));
  const rate = Math.min(100, Math.max(0, asMoney(taxRate)));
  const taxable = roundMoney(Math.max(0, subtotal - lineDiscountTotal - headerDiscount));
  const headerTax = roundMoney(taxable * (rate / 100));
  const taxAmount = roundMoney(headerTax + lineTaxTotal);
  const total = roundMoney(taxable + taxAmount);
  return {
    subtotal,
    lineDiscountTotal,
    lineTaxTotal,
    discountAmount: headerDiscount,
    taxRate: rate,
    headerTax,
    taxAmount,
    total,
  };
}

export function deriveInvoiceStatus(args: {
  currentStatus: InvoiceStatus;
  total: number;
  amountPaid: number;
  dueDate?: Date | null;
  now?: Date;
}): InvoiceStatus {
  const { currentStatus, total, amountPaid, dueDate } = args;
  if (currentStatus === 'cancelled' || currentStatus === 'draft') {
    return currentStatus;
  }

  const paid = roundMoney(Math.max(0, amountPaid));
  const invoiceTotal = roundMoney(total);
  const now = args.now ?? new Date();
  const pastDue = Boolean(dueDate && dueDate.getTime() < now.getTime());

  if (paid + MONEY_EPS >= invoiceTotal && paid > MONEY_EPS) {
    return 'paid';
  }
  if (paid > MONEY_EPS && paid + MONEY_EPS < invoiceTotal) {
    return pastDue ? 'overdue' : 'partial';
  }
  if (pastDue) return 'overdue';
  if (currentStatus === 'paid' || currentStatus === 'partial' || currentStatus === 'overdue') {
    return 'issued';
  }
  return currentStatus;
}

function parseJson(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function mapLine(row: any): InvoiceLineItem {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    organizationId: row.organization_id,
    description: row.description,
    quantity: asMoney(row.quantity, 1),
    unitPrice: asMoney(row.unit_price),
    amount: asMoney(row.amount),
    tax: asMoney(row.tax),
    discount: asMoney(row.discount),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPayment(row: any): InvoicePayment {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    organizationId: row.organization_id,
    amount: asMoney(row.amount),
    method: isInvoicePaymentMethod(row.method) ? row.method : 'manual',
    reference: row.reference ?? null,
    notes: row.notes ?? null,
    recordedBy: row.recorded_by ?? null,
    paymentTransactionId: row.payment_transaction_id ?? null,
    paidAt: row.paid_at,
    createdAt: row.created_at,
  };
}

function mapHeader(row: any): Omit<AdminInvoice, 'lineItems' | 'payments' | 'balanceDue'> {
  const status = isInvoiceStatus(row.status) ? row.status : 'issued';
  return {
    id: row.id,
    organizationId: row.organization_id,
    organizationName: row.organization_name ?? null,
    invoiceNumber: row.invoice_number,
    htmlContent: row.html_content,
    data: parseJson(row.data),
    currency: row.currency || 'USD',
    dueDate: row.due_date ?? null,
    status,
    taxRate: asMoney(row.tax_rate),
    discountAmount: asMoney(row.discount_amount),
    subtotal: asMoney(row.subtotal),
    taxAmount: asMoney(row.tax_amount),
    totalAmount: asMoney(row.total_amount),
    amountPaid: asMoney(row.amount_paid),
    notes: row.notes ?? null,
    issuedAt: row.issued_at ?? null,
    paidAt: row.paid_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function assemble(
  header: Omit<AdminInvoice, 'lineItems' | 'payments' | 'balanceDue'>,
  lineItems: InvoiceLineItem[],
  payments: InvoicePayment[],
): AdminInvoice {
  return {
    ...header,
    balanceDue: roundMoney(Math.max(0, header.totalAmount - header.amountPaid)),
    lineItems,
    payments,
  };
}

function assertMutable(status: InvoiceStatus): void {
  if (status === 'cancelled') {
    throw new InvoiceLedgerError('Cancelled invoices cannot be edited', 409, 'INVOICE_CANCELLED');
  }
}

function validateLineWrite(input: LineItemWrite): {
  description: string;
  quantity: number;
  unitPrice: number;
  tax: number;
  discount: number;
  amount: number;
} {
  const description = String(input.description ?? '').trim();
  if (!description) {
    throw new InvoiceLedgerError('Line item description is required', 400, 'VALIDATION_ERROR');
  }
  const quantity = asMoney(input.quantity, 1);
  if (quantity <= 0) {
    throw new InvoiceLedgerError('Quantity must be greater than 0', 400, 'VALIDATION_ERROR');
  }
  const unitPrice = asMoney(input.unitPrice);
  const tax = asMoney(input.tax);
  const discount = asMoney(input.discount);
  if (tax < 0) {
    throw new InvoiceLedgerError('Line tax cannot be negative', 400, 'VALIDATION_ERROR');
  }
  if (discount < 0) {
    throw new InvoiceLedgerError('Line discount cannot be negative', 400, 'VALIDATION_ERROR');
  }
  return {
    description,
    quantity,
    unitPrice,
    tax,
    discount,
    amount: roundMoney(quantity * unitPrice),
  };
}

const INVOICE_HEADER_SQL = `
  SELECT
    bi.id,
    bi.organization_id,
    o.name AS organization_name,
    bi.invoice_number,
    bi.html_content,
    bi.data,
    bi.total_amount,
    bi.currency,
    bi.due_date,
    bi.status,
    bi.tax_rate,
    bi.discount_amount,
    bi.subtotal,
    bi.tax_amount,
    bi.amount_paid,
    bi.notes,
    bi.issued_at,
    bi.paid_at,
    bi.created_at,
    bi.updated_at
  FROM billing_invoices bi
  LEFT JOIN organizations o ON o.id = bi.organization_id
`;

async function fetchHeader(
  db: Queryable,
  invoiceId: string,
  organizationId?: string,
): Promise<ReturnType<typeof mapHeader> | null> {
  const result = organizationId
    ? await db.query(`${INVOICE_HEADER_SQL} WHERE bi.id = $1 AND bi.organization_id = $2`, [
        invoiceId,
        organizationId,
      ])
    : await db.query(`${INVOICE_HEADER_SQL} WHERE bi.id = $1`, [invoiceId]);
  if (!result.rows[0]) return null;
  return mapHeader(result.rows[0]);
}

async function lockInvoice(
  client: Queryable,
  invoiceId: string,
  organizationId: string,
): Promise<ReturnType<typeof mapHeader>> {
  const result = await client.query(
    `SELECT
       bi.id,
       bi.organization_id,
       o.name AS organization_name,
       bi.invoice_number,
       bi.html_content,
       bi.data,
       bi.total_amount,
       bi.currency,
       bi.due_date,
       bi.status,
       bi.tax_rate,
       bi.discount_amount,
       bi.subtotal,
       bi.tax_amount,
       bi.amount_paid,
       bi.notes,
       bi.issued_at,
       bi.paid_at,
       bi.created_at,
       bi.updated_at
     FROM billing_invoices bi
     LEFT JOIN organizations o ON o.id = bi.organization_id
     WHERE bi.id = $1 AND bi.organization_id = $2
     FOR UPDATE OF bi`,
    [invoiceId, organizationId],
  );
  if (!result.rows[0]) {
    throw new InvoiceLedgerError('Invoice not found', 404, 'INVOICE_NOT_FOUND');
  }
  return mapHeader(result.rows[0]);
}

async function listLineItems(
  db: Queryable,
  invoiceId: string,
  organizationId: string,
): Promise<InvoiceLineItem[]> {
  const result = await db.query(
    `SELECT id, invoice_id, organization_id, description, quantity, unit_price,
            amount, tax, discount, sort_order, created_at, updated_at
     FROM billing_invoice_line_items
     WHERE invoice_id = $1 AND organization_id = $2
     ORDER BY sort_order ASC, created_at ASC`,
    [invoiceId, organizationId],
  );
  return result.rows.map(mapLine);
}

async function listPayments(
  db: Queryable,
  invoiceId: string,
  organizationId: string,
): Promise<InvoicePayment[]> {
  const result = await db.query(
    `SELECT id, invoice_id, organization_id, amount, method, reference, notes,
            recorded_by, payment_transaction_id, paid_at, created_at
     FROM billing_invoice_payments
     WHERE invoice_id = $1 AND organization_id = $2
     ORDER BY paid_at ASC, created_at ASC`,
    [invoiceId, organizationId],
  );
  return result.rows.map(mapPayment);
}

function receiptItemsFromData(data: Record<string, unknown>): LineItemWrite[] {
  const raw = data.items;
  if (!Array.isArray(raw)) return [];
  const items: LineItemWrite[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const description = String(row.description ?? '').trim();
    if (!description) continue;
    items.push({
      description,
      quantity: asMoney(row.quantity, 1) || 1,
      unitPrice: asMoney(row.unitPrice ?? row.unit_price ?? row.amount),
      tax: asMoney(row.tax),
      discount: asMoney(row.discount),
    });
  }
  return items;
}

async function hydrateLineItemsIfNeeded(
  db: Queryable,
  header: ReturnType<typeof mapHeader>,
): Promise<InvoiceLineItem[]> {
  const existing = await listLineItems(db, header.id, header.organizationId);
  if (existing.length > 0) return existing;

  const receiptItems = receiptItemsFromData(header.data);
  if (receiptItems.length === 0) return [];

  const inserted: InvoiceLineItem[] = [];
  for (let index = 0; index < receiptItems.length; index += 1) {
    let parsed: ReturnType<typeof validateLineWrite>;
    try {
      parsed = validateLineWrite(receiptItems[index]);
    } catch {
      continue;
    }
    const result = await db.query(
      `INSERT INTO billing_invoice_line_items (
         invoice_id, organization_id, description, quantity, unit_price,
         amount, tax, discount, sort_order
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, invoice_id, organization_id, description, quantity, unit_price,
                 amount, tax, discount, sort_order, created_at, updated_at`,
      [
        header.id,
        header.organizationId,
        parsed.description,
        parsed.quantity,
        parsed.unitPrice,
        parsed.amount,
        parsed.tax,
        parsed.discount,
        index,
      ],
    );
    inserted.push(mapLine(result.rows[0]));
  }
  return inserted;
}

function toInvoiceData(
  header: ReturnType<typeof mapHeader>,
  lines: InvoiceLineItem[],
  totals: InvoiceTotals,
  status: InvoiceStatus,
): InvoiceData {
  const items: InvoiceItem[] = lines.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    amount: line.amount,
  }));
  return {
    id: header.id,
    invoiceNumber: header.invoiceNumber,
    organizationId: header.organizationId,
    organizationName: header.organizationName ?? undefined,
    items,
    subtotal: totals.subtotal,
    tax: totals.taxAmount,
    discount: totals.discountAmount,
    total: totals.total,
    currency: header.currency,
    createdAt: header.createdAt instanceof Date ? header.createdAt : new Date(header.createdAt),
    dueDate: header.dueDate ? new Date(header.dueDate) : undefined,
    status,
  };
}

async function persistTotals(
  client: Queryable,
  header: ReturnType<typeof mapHeader>,
  lines: InvoiceLineItem[],
  amountPaid: number,
  statusOverride?: InvoiceStatus,
): Promise<ReturnType<typeof mapHeader>> {
  const totals = computeInvoiceTotals(
    lines.map((line) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      tax: line.tax,
      discount: line.discount,
    })),
    header.taxRate,
    header.discountAmount,
  );
  const paid = roundMoney(Math.max(0, amountPaid));
  let status =
    statusOverride ??
    deriveInvoiceStatus({
      currentStatus: header.status,
      total: totals.total,
      amountPaid: paid,
      dueDate: header.dueDate,
    });
  if (statusOverride === 'cancelled' || statusOverride === 'draft') {
    status = statusOverride;
  }

  const paidAt =
    status === 'paid' ? header.paidAt ?? new Date() : status === 'cancelled' ? header.paidAt : null;
  const issuedAt = header.issuedAt ?? (status === 'draft' ? null : header.createdAt);

  const data = {
    ...header.data,
    items: lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      amount: line.amount,
      tax: line.tax,
      discount: line.discount,
    })),
    subtotal: totals.subtotal,
    tax: totals.taxAmount,
    discount: totals.discountAmount,
    taxRate: totals.taxRate,
    total: totals.total,
    status,
    dueDate: header.dueDate,
  };

  let htmlContent = header.htmlContent;
  try {
    htmlContent = await InvoiceService.generateInvoiceHTML(
      toInvoiceData({ ...header, status, dueDate: header.dueDate }, lines, totals, status),
      config.COMPANY_NAME,
    );
  } catch (error) {
    console.error('Failed to regenerate invoice HTML artifact:', error);
  }

  const updated = await client.query(
    `UPDATE billing_invoices
     SET subtotal = $3,
         tax_amount = $4,
         discount_amount = $5,
         tax_rate = $6,
         total_amount = $7,
         amount_paid = $8,
         status = $9,
         due_date = $10,
         notes = $11,
         issued_at = $12,
         paid_at = $13,
         data = $14::jsonb,
         html_content = $15
     WHERE id = $1 AND organization_id = $2
     RETURNING id, organization_id, invoice_number, html_content, data, total_amount,
               currency, due_date, status, tax_rate, discount_amount, subtotal, tax_amount,
               amount_paid, notes, issued_at, paid_at, created_at, updated_at`,
    [
      header.id,
      header.organizationId,
      totals.subtotal,
      totals.taxAmount,
      totals.discountAmount,
      totals.taxRate,
      totals.total,
      paid,
      status,
      header.dueDate,
      header.notes,
      issuedAt,
      paidAt,
      JSON.stringify(data),
      htmlContent,
    ],
  );

  if (!updated.rows[0]) {
    throw new InvoiceLedgerError('Invoice not found', 404, 'INVOICE_NOT_FOUND');
  }

  return mapHeader({
    ...updated.rows[0],
    organization_name: header.organizationName,
  });
}

async function loadAssembled(
  db: Queryable,
  invoiceId: string,
  organizationId?: string,
): Promise<AdminInvoice | null> {
  const header = await fetchHeader(db, invoiceId, organizationId);
  if (!header) return null;
  const lineItems = await hydrateLineItemsIfNeeded(db, header);
  const payments = await listPayments(db, header.id, header.organizationId);
  const fresh = await fetchHeader(db, header.id, header.organizationId);
  return assemble(fresh ?? header, lineItems, payments);
}

export async function getInvoice(
  invoiceId: string,
  organizationId?: string,
): Promise<AdminInvoice | null> {
  return transaction(async (client: PoolClient) => loadAssembled(client, invoiceId, organizationId));
}

export async function listInvoices(options: {
  organizationId?: string;
  limit?: number;
  offset?: number;
}): Promise<Array<Omit<AdminInvoice, 'htmlContent' | 'data' | 'lineItems' | 'payments' | 'notes'>>> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const offset = Math.max(0, options.offset ?? 0);
  const params: unknown[] = [limit, offset];
  let where = '';
  if (options.organizationId) {
    params.push(options.organizationId);
    where = 'WHERE bi.organization_id = $3';
  }

  const result = await query(
    `SELECT
       bi.id,
       bi.organization_id,
       o.name AS organization_name,
       bi.invoice_number,
       bi.total_amount,
       bi.currency,
       bi.due_date,
       bi.status,
       bi.tax_rate,
       bi.discount_amount,
       bi.subtotal,
       bi.tax_amount,
       bi.amount_paid,
       bi.issued_at,
       bi.paid_at,
       bi.created_at,
       bi.updated_at
     FROM billing_invoices bi
     LEFT JOIN organizations o ON o.id = bi.organization_id
     ${where}
     ORDER BY bi.created_at DESC
     LIMIT $1 OFFSET $2`,
    params,
  );

  return result.rows.map((row: any) => {
    const header = mapHeader({ ...row, html_content: '', data: {} });
    return {
      ...header,
      balanceDue: roundMoney(Math.max(0, header.totalAmount - header.amountPaid)),
    };
  });
}

export async function updateInvoice(
  invoiceId: string,
  organizationId: string,
  patch: UpdateInvoicePatch,
): Promise<AdminInvoice> {
  return transaction(async (client: PoolClient) => {
    const header = await lockInvoice(client, invoiceId, organizationId);
    assertMutable(header.status);

    if (patch.dueDate !== undefined) header.dueDate = patch.dueDate;
    if (patch.taxRate !== undefined) {
      if (patch.taxRate < 0 || patch.taxRate > 100) {
        throw new InvoiceLedgerError('Tax rate must be between 0 and 100', 400, 'VALIDATION_ERROR');
      }
      header.taxRate = roundMoney(patch.taxRate);
    }
    if (patch.discountAmount !== undefined) {
      if (patch.discountAmount < 0) {
        throw new InvoiceLedgerError('Discount cannot be negative', 400, 'VALIDATION_ERROR');
      }
      header.discountAmount = roundMoney(patch.discountAmount);
    }
    if (patch.notes !== undefined) header.notes = patch.notes;

    let statusOverride: InvoiceStatus | undefined;
    if (patch.status !== undefined) {
      if (!isInvoiceStatus(patch.status)) {
        throw new InvoiceLedgerError('Invalid invoice status', 400, 'VALIDATION_ERROR');
      }
      if (patch.status === 'paid') {
        const linesForCheck = await listLineItems(client, header.id, header.organizationId);
        const totals = computeInvoiceTotals(
          linesForCheck.map((line) => ({
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            tax: line.tax,
            discount: line.discount,
          })),
          header.taxRate,
          header.discountAmount,
        );
        if (header.amountPaid + MONEY_EPS < totals.total) {
          throw new InvoiceLedgerError(
            'Cannot mark paid while a balance remains; record a payment instead',
            409,
            'INVOICE_BALANCE_DUE',
          );
        }
      }
      header.status = patch.status;
      statusOverride = patch.status;
    }

    const lines = await listLineItems(client, header.id, header.organizationId);
    const saved = await persistTotals(client, header, lines, header.amountPaid, statusOverride);
    const payments = await listPayments(client, saved.id, saved.organizationId);
    const freshLines = await listLineItems(client, saved.id, saved.organizationId);
    return assemble(saved, freshLines, payments);
  });
}

export async function addLineItem(
  invoiceId: string,
  organizationId: string,
  input: LineItemWrite,
): Promise<AdminInvoice> {
  const parsed = validateLineWrite(input);
  return transaction(async (client: PoolClient) => {
    const header = await lockInvoice(client, invoiceId, organizationId);
    assertMutable(header.status);
    const orderResult = await client.query(
      `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order
       FROM billing_invoice_line_items
       WHERE invoice_id = $1 AND organization_id = $2`,
      [invoiceId, organizationId],
    );
    const sortOrder = Number(orderResult.rows[0]?.next_order ?? 0);
    await client.query(
      `INSERT INTO billing_invoice_line_items (
         invoice_id, organization_id, description, quantity, unit_price,
         amount, tax, discount, sort_order
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        invoiceId,
        organizationId,
        parsed.description,
        parsed.quantity,
        parsed.unitPrice,
        parsed.amount,
        parsed.tax,
        parsed.discount,
        sortOrder,
      ],
    );
    const lines = await listLineItems(client, invoiceId, organizationId);
    const saved = await persistTotals(client, header, lines, header.amountPaid);
    const payments = await listPayments(client, saved.id, saved.organizationId);
    return assemble(saved, lines, payments);
  });
}

export async function updateLineItem(
  invoiceId: string,
  organizationId: string,
  itemId: string,
  input: LineItemWrite,
): Promise<AdminInvoice> {
  const parsed = validateLineWrite(input);
  return transaction(async (client: PoolClient) => {
    const header = await lockInvoice(client, invoiceId, organizationId);
    assertMutable(header.status);
    const updated = await client.query(
      `UPDATE billing_invoice_line_items
       SET description = $4,
           quantity = $5,
           unit_price = $6,
           amount = $7,
           tax = $8,
           discount = $9
       WHERE id = $1 AND invoice_id = $2 AND organization_id = $3
       RETURNING id`,
      [
        itemId,
        invoiceId,
        organizationId,
        parsed.description,
        parsed.quantity,
        parsed.unitPrice,
        parsed.amount,
        parsed.tax,
        parsed.discount,
      ],
    );
    if (!updated.rows[0]) {
      throw new InvoiceLedgerError('Line item not found', 404, 'LINE_ITEM_NOT_FOUND');
    }
    const lines = await listLineItems(client, invoiceId, organizationId);
    const saved = await persistTotals(client, header, lines, header.amountPaid);
    const payments = await listPayments(client, saved.id, saved.organizationId);
    return assemble(saved, lines, payments);
  });
}

export async function removeLineItem(
  invoiceId: string,
  organizationId: string,
  itemId: string,
): Promise<AdminInvoice> {
  return transaction(async (client: PoolClient) => {
    const header = await lockInvoice(client, invoiceId, organizationId);
    assertMutable(header.status);
    const deleted = await client.query(
      `DELETE FROM billing_invoice_line_items
       WHERE id = $1 AND invoice_id = $2 AND organization_id = $3
       RETURNING id`,
      [itemId, invoiceId, organizationId],
    );
    if (!deleted.rows[0]) {
      throw new InvoiceLedgerError('Line item not found', 404, 'LINE_ITEM_NOT_FOUND');
    }
    const lines = await listLineItems(client, invoiceId, organizationId);
    const saved = await persistTotals(client, header, lines, header.amountPaid);
    const payments = await listPayments(client, saved.id, saved.organizationId);
    return assemble(saved, lines, payments);
  });
}

export async function recordPayment(
  invoiceId: string,
  organizationId: string,
  input: RecordPaymentInput,
): Promise<AdminInvoice> {
  const amount = roundMoney(input.amount);
  if (amount <= 0) {
    throw new InvoiceLedgerError('Payment amount must be greater than 0', 400, 'VALIDATION_ERROR');
  }
  if (!isInvoicePaymentMethod(input.method)) {
    throw new InvoiceLedgerError('Invalid payment method', 400, 'VALIDATION_ERROR');
  }

  return transaction(async (client: PoolClient) => {
    const header = await lockInvoice(client, invoiceId, organizationId);
    assertMutable(header.status);

    const lines = await listLineItems(client, invoiceId, organizationId);
    const totals = computeInvoiceTotals(
      lines.map((line) => ({
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        tax: line.tax,
        discount: line.discount,
      })),
      header.taxRate,
      header.discountAmount,
    );
    const balanceDue = roundMoney(Math.max(0, totals.total - header.amountPaid));
    if (amount > balanceDue + MONEY_EPS) {
      throw new InvoiceLedgerError(
        `Payment exceeds balance due (${balanceDue.toFixed(6)})`,
        409,
        'PAYMENT_EXCEEDS_BALANCE',
      );
    }

    if (input.paymentTransactionId) {
      const txn = await client.query(
        `SELECT id FROM payment_transactions
         WHERE id = $1 AND organization_id = $2`,
        [input.paymentTransactionId, organizationId],
      );
      if (!txn.rows[0]) {
        throw new InvoiceLedgerError(
          'Payment transaction not found for this organization',
          404,
          'TRANSACTION_NOT_FOUND',
        );
      }
    }

    await client.query(
      `INSERT INTO billing_invoice_payments (
         invoice_id, organization_id, amount, method, reference, notes,
         recorded_by, payment_transaction_id, paid_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        invoiceId,
        organizationId,
        amount,
        input.method,
        input.reference ?? null,
        input.notes ?? null,
        input.recordedBy ?? null,
        input.paymentTransactionId ?? null,
        input.paidAt ?? new Date(),
      ],
    );

    const saved = await persistTotals(client, header, lines, roundMoney(header.amountPaid + amount));
    const payments = await listPayments(client, saved.id, saved.organizationId);
    return assemble(saved, lines, payments);
  });
}
