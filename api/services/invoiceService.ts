/**
 * Invoice Service for SkyPanelV2
 * Handles invoice generation, storage, and export
 */

import { query } from '../lib/database.js';
import type { PoolClient } from 'pg';
import { themeService, resolveThemePalette, type ThemePalette } from './themeService.js';
import { config } from '../config/index.js';
import PDFDocument from 'pdfkit';

export interface InvoiceData {
  id: string;
  invoiceNumber: string;
  organizationId: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  organizationName?: string;
  title?: string;
  description?: string;
  items: InvoiceItem[];
  subtotal: number;
  tax: number;
  discount?: number;
  total: number;
  currency: string;
  createdAt: Date;
  dueDate?: Date;
  status: 'draft' | 'issued' | 'paid' | 'cancelled' | 'partial' | 'overdue';
  walletBalanceBefore?: number | null;
  walletBalanceAfter?: number | null;
  /** Net wallet impact of the signed line sum: money out, in, or neutral. */
  netDirection?: InvoiceNetDirection;
}

export interface InvoiceItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  /** Wallet direction of this line; stored amounts stay non-negative magnitudes. */
  kind?: InvoiceLineKind;
}

const resolveInvoicePalette = async (themePalette?: ThemePalette): Promise<ThemePalette> =>
  themePalette ?? resolveThemePalette(await themeService.getThemeConfig());

export function injectInvoiceThemeIntoHTML(htmlContent: string, palette: ThemePalette): string {
  const colors = {
    bg: palette.background,
    fg: palette.foreground,
    card: palette.card,
    cardFg: palette.cardForeground,
    muted: palette.muted,
    mutedFg: palette.mutedForeground,
    border: palette.border,
    primary: palette.primary,
    primaryFg: palette.primaryForeground,
    secondary: palette.secondary,
    secondaryFg: palette.secondaryForeground,
    accent: palette.accent,
    accentFg: palette.accentForeground,
    destructive: palette.destructive,
    destructiveFg: palette.destructiveForeground,
  };

  const themeCSS = `<style data-invoice-theme>
body { background: ${colors.bg} !important; color: ${colors.fg} !important; }
.container { background: ${colors.card} !important; color: ${colors.cardFg} !important; }
.header { border-bottom-color: ${colors.primary} !important; }
.company-info h1 { color: ${colors.primary} !important; }
.invoice-info h2 { color: ${colors.primary} !important; }
.company-info p { color: ${colors.mutedFg} !important; }
.invoice-meta { background: ${colors.secondary} !important; }
.invoice-meta-label { color: ${colors.mutedFg} !important; }
.invoice-meta-value { color: ${colors.cardFg} !important; }
table thead { background: ${colors.secondary} !important; }
table th { color: ${colors.secondaryFg} !important; border-bottom-color: ${colors.border} !important; }
table td { border-bottom-color: ${colors.border} !important; color: ${colors.cardFg} !important; }
.totals-row { border-bottom-color: ${colors.border} !important; }
.totals-row.total { border-bottom-color: ${colors.primary} !important; color: ${colors.primary} !important; }
.status-badge { background: ${colors.secondary} !important; color: ${colors.secondaryFg} !important; }
.status-badge.issued { background: ${colors.primary} !important; color: ${colors.primaryFg} !important; }
.status-badge.paid { background: ${colors.accent} !important; color: ${colors.accentFg} !important; }
.status-badge.draft { background: ${colors.muted} !important; color: ${colors.mutedFg} !important; }
.status-badge.cancelled { background: ${colors.destructive} !important; color: ${colors.destructiveFg} !important; }
.status-badge.partial { background: ${colors.secondary} !important; color: ${colors.secondaryFg} !important; }
.status-badge.overdue { background: ${colors.destructive} !important; color: ${colors.destructiveFg} !important; }
.footer { border-top-color: ${colors.border} !important; color: ${colors.mutedFg} !important; }
h3 { color: ${colors.primary} !important; }
</style>`;

  return htmlContent.replace('</head>', `${themeCSS}\n</head>`);
}

const formatInvoiceAmount = (amount: number): string => {
  if (!Number.isFinite(amount)) {
    return '0.000000';
  }

  return amount.toFixed(6);
};

/** Wallet direction of a single invoice line: money out, in, or informational. */
export type InvoiceLineKind = 'charge' | 'credit' | 'adjustment';

/** Net wallet impact of a whole invoice: money out, in, or neutral. */
export type InvoiceNetDirection = 'debit' | 'credit' | 'neutral';

interface LineKindSource {
  kind?: unknown;
  description?: unknown;
}

/**
 * Resolve a line item's wallet direction. Stored amounts are non-negative
 * magnitudes (migration 201); direction lives in the machine-readable `kind`
 * field on new invoices and, as a legacy fallback, in the `Charge:` /
 * `Credit:` / `Adjustment:` description prefix every generator has always
 * written. Prefix-less lines (INV-SVC / INV-HOST cycle statements) are
 * charges by construction.
 */
export function invoiceLineKindOf(item: LineKindSource | null | undefined): InvoiceLineKind {
  const kind = typeof item?.kind === 'string' ? item.kind.toLowerCase() : '';
  if (kind === 'charge' || kind === 'credit' || kind === 'adjustment') {
    return kind;
  }
  const description = typeof item?.description === 'string' ? item.description : '';
  if (description.startsWith('Credit:')) return 'credit';
  if (description.startsWith('Adjustment:')) return 'adjustment';
  return 'charge';
}

/** Signed wallet impact of a line's magnitude: credits positive, charges negative, adjustments zero. */
export function signedInvoiceLineAmount(
  item: (LineKindSource & { amount?: unknown }) | null | undefined,
): number {
  const raw = Number(item?.amount);
  const magnitude = Number.isFinite(raw) ? Math.abs(raw) : 0;
  const kind = invoiceLineKindOf(item);
  if (kind === 'credit') return magnitude;
  if (kind === 'charge') return magnitude === 0 ? 0 : -magnitude;
  return 0;
}

interface NetDirectionSource {
  netDirection?: unknown;
  items?: unknown;
}

/**
 * Derive an invoice's net wallet direction at read time so legacy rows
 * (stored before `data.netDirection` existed) resolve as well as new ones.
 * Prefers the stored flag, then nets the line items' signed magnitudes,
 * then falls back to invoice-number prefixes (INV-DAILY / INV-SVC /
 * INV-HOST are charge statements). Unknown shapes are neutral.
 */
export function deriveInvoiceNetDirection(
  data: NetDirectionSource | null | undefined,
  invoiceNumber?: string,
): InvoiceNetDirection {
  const stored = typeof data?.netDirection === 'string' ? (data.netDirection as string).toLowerCase() : '';
  if (stored === 'debit' || stored === 'credit' || stored === 'neutral') {
    return stored;
  }

  const items = Array.isArray(data?.items) ? (data?.items as Array<LineKindSource & { amount?: unknown }>) : [];
  if (items.length > 0) {
    let net = 0;
    for (const item of items) {
      net += signedInvoiceLineAmount(item);
    }
    if (net > 0) return 'credit';
    if (net < 0) return 'debit';
    return 'neutral';
  }

  if (
    typeof invoiceNumber === 'string' &&
    (invoiceNumber.startsWith('INV-DAILY') ||
      invoiceNumber.startsWith('INV-SVC') ||
      invoiceNumber.startsWith('INV-HOST'))
  ) {
    return 'debit';
  }
  return 'neutral';
}

/**
 * Format a magnitude with an explicit wallet-direction sign for invoice
 * documents: credits `+`, charges/debits `-`, neutral unsigned. Zero never
 * carries a sign (no `-0.000000`).
 */
export function formatSignedInvoiceAmount(
  amount: number,
  direction: InvoiceLineKind | InvoiceNetDirection,
): string {
  const raw = Number.isFinite(amount) ? amount : 0;
  const text = formatInvoiceAmount(Math.abs(raw));
  if (parseFloat(text) === 0) return text;
  if (direction === 'credit') return `+${text}`;
  if (direction === 'charge' || direction === 'debit') return `-${text}`;
  return text;
}

/**
 * Coarse invoice classification by invoice-number prefix. 'other' is the
 * complement of the four prefixes (generic `INV-<ts>` receipts).
 */
export type InvoiceTypeFilter = 'daily' | 'hosting' | 'transaction' | 'service' | 'other';

export interface InvoiceListFilters {
  status?: string;
  type?: InvoiceTypeFilter;
}

export const INVOICE_TYPE_PREFIXES: Record<Exclude<InvoiceTypeFilter, 'other'>, string> = {
  daily: 'INV-DAILY-%',
  hosting: 'INV-HOST-%',
  transaction: 'INV-TXN-%',
  service: 'INV-SVC-%',
};

/**
 * Number of filter slots bound by InvoiceService.listInvoices' static filter
 * SQL: $2 status, $3 LIKE prefix, $4-$7 NOT LIKE prefixes (the 'other'
 * complement). listInvoices binds organization_id as $1 and LIMIT/OFFSET
 * after these.
 */
export const INVOICE_LIST_FILTER_PARAM_COUNT = 6;

/**
 * Map validated list filters to the ordered bound-parameter list consumed by
 * the static filter SQL in InvoiceService.listInvoices. Pure — every value
 * becomes a bound parameter; the query text itself is a compile-time constant
 * (NULL-sentinel pattern, no SQL composition).
 */
export function buildInvoiceListFilterParams(filters?: InvoiceListFilters): unknown[] {
  const status =
    typeof filters?.status === 'string' ? filters.status.trim().toLowerCase() : '';
  const type = filters?.type;

  const params: unknown[] = [status || null];

  if (type && type in INVOICE_TYPE_PREFIXES) {
    params.push(INVOICE_TYPE_PREFIXES[type as Exclude<InvoiceTypeFilter, 'other'>]);
  } else {
    params.push(null);
  }

  if (type === 'other') {
    params.push(...Object.values(INVOICE_TYPE_PREFIXES));
  } else {
    params.push(null, null, null, null);
  }

  return params;
}

export class InvoiceService {
  private static invoiceTableEnsured = false;

  /**
   * Ensure the billing_invoices table exists before performing operations.
   */
  private static async ensureInvoiceTable(): Promise<void> {
    if (this.invoiceTableEnsured) {
      return;
    }

    try {
      await query(`
        CREATE TABLE IF NOT EXISTS billing_invoices (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
          invoice_number TEXT NOT NULL,
          html_content TEXT NOT NULL,
          data JSONB NOT NULL DEFAULT '{}',
          total_amount DECIMAL(12,4) NOT NULL DEFAULT 0.0000,
          currency TEXT NOT NULL DEFAULT 'USD',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await query(
        `CREATE INDEX IF NOT EXISTS idx_billing_invoices_org ON billing_invoices(organization_id)`
      );

      await query(
        `CREATE INDEX IF NOT EXISTS idx_billing_invoices_created_at ON billing_invoices(created_at)`
      );

      this.invoiceTableEnsured = true;
    } catch (error) {
      console.error('Failed to ensure billing_invoices table exists:', error);
      throw error;
    }
  }

  static async resolveWalletBalances(
    organizationId: string,
    options?: { transactionIds?: string[]; startDate?: Date; endDate?: Date }
  ): Promise<{ walletBalanceBefore: number | null; walletBalanceAfter: number | null }> {
    const result: { walletBalanceBefore: number | null; walletBalanceAfter: number | null } = {
      walletBalanceBefore: null,
      walletBalanceAfter: null,
    };

    try {
      if (options?.transactionIds && options.transactionIds.length > 0) {
        const placeholders = options.transactionIds.map((_, i) => `$${i + 2}`).join(', ');
        const rows = await query(
          `SELECT id, metadata, created_at
           FROM payment_transactions
           WHERE id IN (${placeholders}) AND organization_id = $1
           ORDER BY created_at ASC`,
          [organizationId, ...options.transactionIds]
        );

        if (rows.rows.length > 0) {
          const firstMeta = typeof rows.rows[0].metadata === 'string'
            ? JSON.parse(rows.rows[0].metadata) : rows.rows[0].metadata;
          result.walletBalanceBefore = firstMeta?.balance_before ?? firstMeta?.balanceBefore ?? null;

          const lastMeta = typeof rows.rows[rows.rows.length - 1].metadata === 'string'
            ? JSON.parse(rows.rows[rows.rows.length - 1].metadata)
            : rows.rows[rows.rows.length - 1].metadata;
          result.walletBalanceAfter = lastMeta?.balance_after ?? lastMeta?.balanceAfter ?? null;
        }
      } else if (options?.startDate && options?.endDate) {
        const rows = await query(
          `SELECT id, metadata, created_at
           FROM payment_transactions
           WHERE organization_id = $1
             AND created_at >= $2 AND created_at <= $3
             AND status IN ('completed', 'refunded')
           ORDER BY created_at ASC
           LIMIT 1`,
          [organizationId, options.startDate, options.endDate]
        );

        if (rows.rows.length > 0) {
          const firstMeta = typeof rows.rows[0].metadata === 'string'
            ? JSON.parse(rows.rows[0].metadata) : rows.rows[0].metadata;
          result.walletBalanceBefore = firstMeta?.balance_before ?? firstMeta?.balanceBefore ?? null;
        }

        const lastRows = await query(
          `SELECT id, metadata, created_at
           FROM payment_transactions
           WHERE organization_id = $1
             AND created_at >= $2 AND created_at <= $3
             AND status IN ('completed', 'refunded')
           ORDER BY created_at DESC
           LIMIT 1`,
          [organizationId, options.startDate, options.endDate]
        );

        if (lastRows.rows.length > 0) {
          const lastMeta = typeof lastRows.rows[0].metadata === 'string'
            ? JSON.parse(lastRows.rows[0].metadata) : lastRows.rows[0].metadata;
          result.walletBalanceAfter = lastMeta?.balance_after ?? lastMeta?.balanceAfter ?? null;
        }
      }
    } catch (error) {
      console.error('Failed to resolve wallet balances:', error);
    }

    return result;
  }

  /**
   * Render a stored invoice (as returned by getInvoice/getInvoiceById, i.e.
   * `{ invoiceNumber, organizationName, createdAt, currency, totalAmount,
   * data }` where `data` is the InvoiceData JSON blob persisted at creation
   * time) to a PDF Buffer using pdfkit.
   *
   * Deliberately scoped to this one invoice layout - not a general
   * HTML-to-PDF renderer. Mirrors the sections of generateInvoiceHTML
   * (header, meta, bill-to, items table, totals, wallet balances, footer)
   * using pdfkit's drawing primitives instead of re-parsing the stored HTML.
   */
  static async generateInvoicePDF(
    invoice: {
      invoiceNumber: string;
      organizationName?: string | null;
      createdAt: string | Date;
      currency: string;
      totalAmount: number;
      data?: Record<string, any> | null;
    },
    companyName?: string,
    themePalette?: ThemePalette
  ): Promise<Buffer> {
    const resolvedCompanyName = (companyName && companyName.trim()) || config.COMPANY_NAME;
    const palette = await resolveInvoicePalette(themePalette);
    const data = invoice.data ?? {};
    const items: InvoiceItem[] = Array.isArray(data.items) ? data.items : [];
    const subtotal = typeof data.subtotal === 'number' ? data.subtotal : items.reduce((s, i) => s + (i.amount || 0), 0);
    const tax = typeof data.tax === 'number' ? data.tax : 0;
    const total = typeof data.total === 'number' ? data.total : invoice.totalAmount;
    const status = typeof data.status === 'string' ? data.status : 'issued';
    const createdAt = new Date(invoice.createdAt);
    // Wallet direction of the stored magnitude totals — signed display for
    // both new invoices (data.netDirection) and legacy rows (item prefixes).
    const netDirection = deriveInvoiceNetDirection(data, invoice.invoiceNumber);

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ size: 'A4', margin: 50 });
        const chunks: Buffer[] = [];
        doc.on('data', (chunk: Buffer) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
        const primary = palette.primary;
        const mutedFg = palette.mutedForeground;
        const border = palette.border;
        const cardFg = palette.cardForeground;

        // Header: company name + tagline (left), invoice number (right)
        doc.fillColor(primary).fontSize(20).font('Helvetica-Bold').text(resolvedCompanyName, { continued: false });
        doc.fillColor(mutedFg).fontSize(10).font('Helvetica').text('Billing & Payments');
        doc.moveUp(2);
        doc.fillColor(primary).fontSize(18).font('Helvetica-Bold').text('INVOICE', { align: 'right' });
        doc.fillColor(primary).fontSize(12).font('Helvetica-Bold').text(invoice.invoiceNumber, { align: 'right' });
        doc.moveDown(1);
        doc.strokeColor(primary).lineWidth(1.5)
          .moveTo(doc.page.margins.left, doc.y)
          .lineTo(doc.page.width - doc.page.margins.right, doc.y)
          .stroke();
        doc.moveDown(1);

        // Meta block
        doc.fillColor(cardFg).fontSize(10).font('Helvetica-Bold').text('Invoice Date', { continued: true, width: pageWidth / 2 });
        doc.font('Helvetica').text(`   ${createdAt.toLocaleString()}`);
        doc.font('Helvetica-Bold').text('Status', { continued: true });
        doc.font('Helvetica').text(`   ${status.toUpperCase()}`);
        if (invoice.organizationName || data.organizationName) {
          doc.font('Helvetica-Bold').text('Organization', { continued: true });
          doc.font('Helvetica').text(`   ${invoice.organizationName || data.organizationName}`);
        }
        if (data.userName) {
          doc.font('Helvetica-Bold').text('Name', { continued: true });
          doc.font('Helvetica').text(`   ${data.userName}`);
        }
        if (data.userEmail) {
          doc.font('Helvetica-Bold').text('Email', { continued: true });
          doc.font('Helvetica').text(`   ${data.userEmail}`);
        }
        doc.moveDown(1);

        // Items table
        const colDesc = doc.page.margins.left;
        const colQty = colDesc + pageWidth * 0.55;
        const colPrice = colDesc + pageWidth * 0.7;
        const colAmount = colDesc + pageWidth * 0.85;
        const tableTop = doc.y;

        doc.font('Helvetica-Bold').fontSize(10).fillColor(cardFg);
        doc.text('Description', colDesc, tableTop, { width: colQty - colDesc });
        doc.text('Qty', colQty, tableTop, { width: colPrice - colQty, align: 'center' });
        doc.text('Unit Price', colPrice, tableTop, { width: colAmount - colPrice, align: 'right' });
        doc.text('Amount', colAmount, tableTop, { width: pageWidth - (colAmount - colDesc), align: 'right' });
        doc.moveDown(0.5);
        doc.strokeColor(border).lineWidth(1)
          .moveTo(doc.page.margins.left, doc.y)
          .lineTo(doc.page.width - doc.page.margins.right, doc.y)
          .stroke();
        doc.moveDown(0.3);

        doc.font('Helvetica').fontSize(10);
        for (const item of items) {
          const rowY = doc.y;
          doc.text(item.description || '', colDesc, rowY, { width: colQty - colDesc });
          doc.text(String(item.quantity ?? 1), colQty, rowY, { width: colPrice - colQty, align: 'center' });
          doc.text(`$${formatInvoiceAmount(item.unitPrice ?? item.amount)}`, colPrice, rowY, { width: colAmount - colPrice, align: 'right' });
          doc.text(`$${formatSignedInvoiceAmount(item.amount, invoiceLineKindOf(item))}`, colAmount, rowY, { width: pageWidth - (colAmount - colDesc), align: 'right' });
          doc.moveDown(0.6);
        }

        doc.strokeColor(border).lineWidth(1)
          .moveTo(doc.page.margins.left, doc.y)
          .lineTo(doc.page.width - doc.page.margins.right, doc.y)
          .stroke();
        doc.moveDown(0.8);

        // Totals
        const totalsLabelWidth = pageWidth - 120;
        doc.font('Helvetica').fontSize(10).fillColor(cardFg);
        doc.text('Subtotal', doc.page.margins.left, doc.y, { width: totalsLabelWidth, align: 'right' });
        doc.moveUp(1);
        doc.text(`$${formatSignedInvoiceAmount(subtotal, netDirection)}`, doc.page.margins.left + totalsLabelWidth, doc.y, { width: 120, align: 'right' });
        if (tax > 0) {
          doc.text('Tax', doc.page.margins.left, doc.y, { width: totalsLabelWidth, align: 'right' });
          doc.moveUp(1);
          doc.text(`$${formatInvoiceAmount(tax)}`, doc.page.margins.left + totalsLabelWidth, doc.y, { width: 120, align: 'right' });
        }
        doc.font('Helvetica-Bold').fontSize(12).fillColor(primary);
        doc.text('Total', doc.page.margins.left, doc.y, { width: totalsLabelWidth, align: 'right' });
        doc.moveUp(1);
        doc.text(`${invoice.currency} $${formatSignedInvoiceAmount(total, netDirection)}`, doc.page.margins.left + totalsLabelWidth, doc.y, { width: 120, align: 'right' });
        doc.moveDown(1);

        // Totals leave doc.x in the right amount column; reset before body/footer text.
        const contentLeft = doc.page.margins.left;
        doc.x = contentLeft;

        const walletBefore = data.walletBalanceBefore;
        const walletAfter = data.walletBalanceAfter;
        if (walletBefore != null || walletAfter != null) {
          doc.font('Helvetica').fontSize(9).fillColor(mutedFg);
          if (walletBefore != null) {
            doc.text(
              `Wallet Balance Before: ${invoice.currency} $${formatInvoiceAmount(walletBefore)}`,
              contentLeft,
              doc.y,
              { width: pageWidth }
            );
          }
          if (walletAfter != null) {
            doc.text(
              `Wallet Balance After: ${invoice.currency} $${formatInvoiceAmount(walletAfter)}`,
              contentLeft,
              doc.y,
              { width: pageWidth }
            );
          }
          doc.moveDown(0.5);
        }

        doc.fontSize(9).fillColor(mutedFg).text(
          `Thank you for your business with ${resolvedCompanyName}. This is an automated invoice - please retain it for your records.`,
          contentLeft,
          doc.y,
          { width: pageWidth, align: 'center' }
        );
        doc.text(`Generated on ${new Date().toLocaleString()}`, contentLeft, doc.y, {
          width: pageWidth,
          align: 'center',
        });

        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Generate HTML invoice from transaction data
   */
  static async generateInvoiceHTML(
    invoiceData: InvoiceData,
    companyName?: string,
    companyLogo?: string,
    themePalette?: ThemePalette
  ): Promise<string> {
    const resolvedCompanyName =
      (companyName && companyName.trim()) || config.COMPANY_NAME;

    const formattedDate = new Date(invoiceData.createdAt).toLocaleString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short'
    });

    const palette = await resolveInvoicePalette(themePalette);
    const colors = {
      background: palette.background,
      foreground: palette.foreground,
      card: palette.card,
      cardForeground: palette.cardForeground,
      muted: palette.muted,
      mutedForeground: palette.mutedForeground,
      border: palette.border,
      primary: palette.primary,
      primaryForeground: palette.primaryForeground,
      secondary: palette.secondary,
      secondaryForeground: palette.secondaryForeground,
      accent: palette.accent,
      accentForeground: palette.accentForeground,
      destructive: palette.destructive,
      destructiveForeground: palette.destructiveForeground,
      ring: palette.ring,
    };

    const borderStyle = `1px solid ${colors.border}`;

    const netDirection = deriveInvoiceNetDirection(invoiceData, invoiceData.invoiceNumber);

    const itemsHTML = invoiceData.items
      .map(
        (item) => `
      <tr>
        <td style="padding: 12px; border-bottom: ${borderStyle}; color: ${colors.cardForeground};">${item.description}</td>
        <td style="padding: 12px; border-bottom: ${borderStyle}; text-align: center; color: ${colors.cardForeground};">${item.quantity}</td>
        <td style="padding: 12px; border-bottom: ${borderStyle}; text-align: right; color: ${colors.cardForeground};">$${formatInvoiceAmount(item.unitPrice)}</td>
        <td style="padding: 12px; border-bottom: ${borderStyle}; text-align: right; color: ${colors.cardForeground};">$${formatSignedInvoiceAmount(item.amount, invoiceLineKindOf(item))}</td>
      </tr>
    `
      )
      .join('');

    const logoHTML = companyLogo
      ? `<img src="${companyLogo}" alt="${resolvedCompanyName} logo" style="height: 60px; margin-bottom: 20px;" />`
      : '';

    const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Invoice ${invoiceData.invoiceNumber}</title>
      <style>
        * {
          margin: 0;
          padding: 0;
          box-sizing: border-box;
        }
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', sans-serif;
          color: ${colors.foreground};
          background: ${colors.background};
          line-height: 1.6;
        }
        .container {
          max-width: 850px;
          margin: 0 auto;
          padding: 40px;
          background: ${colors.card};
          color: ${colors.cardForeground};
        }
        .header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 40px;
          border-bottom: 2px solid ${colors.primary};
          padding-bottom: 20px;
        }
        .company-info {
          flex: 1;
        }
        .company-info h1 {
          font-size: 28px;
          color: ${colors.primary};
          margin: 10px 0;
        }
        .invoice-info {
          text-align: right;
        }
        .invoice-info h2 {
          font-size: 32px;
          color: ${colors.primary};
          margin-bottom: 10px;
        }
        .invoice-meta {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 20px;
          margin: 20px 0 40px 0;
          padding: 20px;
          background: ${colors.secondary};
          border-radius: 5px;
        }
        .invoice-meta-item {
          display: flex;
          flex-direction: column;
        }
        .invoice-meta-label {
          font-weight: 600;
          color: ${colors.mutedForeground};
          font-size: 12px;
          text-transform: uppercase;
          margin-bottom: 4px;
        }
        .invoice-meta-value {
          font-size: 16px;
          color: ${colors.cardForeground};
        }
        table {
          width: 100%;
          margin: 30px 0;
          border-collapse: collapse;
        }
        table thead {
          background: ${colors.secondary};
        }
        table th {
          padding: 12px;
          text-align: left;
          font-weight: 600;
          color: ${colors.secondaryForeground};
          border-bottom: 2px solid ${colors.border};
        }
        table td {
          padding: 12px;
          border-bottom: ${borderStyle};
        }
        table tr:last-child td {
          border-bottom: none;
        }
        .totals {
          display: flex;
          justify-content: flex-end;
          margin: 30px 0;
        }
        .totals-section {
          width: 300px;
        }
        .totals-row {
          display: flex;
          justify-content: space-between;
          padding: 10px 0;
          border-bottom: ${borderStyle};
        }
        .totals-row.total {
          border-bottom: 2px solid ${colors.primary};
          font-size: 18px;
          font-weight: 600;
          color: ${colors.primary};
          padding: 15px 0;
        }
        .status-badge {
          display: inline-block;
          padding: 6px 12px;
          border-radius: 4px;
          font-size: 12px;
          font-weight: 600;
          text-transform: uppercase;
          margin-top: 20px;
          background: ${colors.secondary};
          color: ${colors.secondaryForeground};
        }
        .status-badge.issued {
          background: ${colors.primary};
          color: ${colors.primaryForeground};
        }
        .status-badge.paid {
          background: ${colors.accent};
          color: ${colors.accentForeground};
        }
        .status-badge.draft {
          background: ${colors.muted};
          color: ${colors.mutedForeground};
        }
        .status-badge.cancelled {
          background: ${colors.destructive};
          color: ${colors.destructiveForeground};
        }
        .footer {
          margin-top: 40px;
          padding-top: 20px;
          border-top: 1px solid ${colors.border};
          font-size: 12px;
          color: ${colors.mutedForeground};
          text-align: center;
        }
        @media print {
          body {
            margin: 0;
            padding: 0;
          }
          .container {
            max-width: 100%;
            margin: 0;
            padding: 0;
          }
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <div class="company-info">
            ${logoHTML}
            <h1>${resolvedCompanyName}</h1>
            <p style="color: ${colors.mutedForeground};">Billing & Payments</p>
          </div>
          <div class="invoice-info">
            <h2>INVOICE</h2>
            <p style="font-size: 18px; color: ${colors.primary}; font-weight: 600;">${invoiceData.invoiceNumber}</p>
          </div>
        </div>

        <div class="invoice-meta">
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Invoice Date</span>
            <span class="invoice-meta-value">${formattedDate}</span>
          </div>
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Invoice Status</span>
            <span class="invoice-meta-value" style="text-transform: capitalize;">${invoiceData.status}</span>
          </div>
          ${invoiceData.dueDate ? `
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Due Date</span>
            <span class="invoice-meta-value">${invoiceData.dueDate.toLocaleString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short'
    })}</span>
          </div>
          ` : ''}
          ${invoiceData.userId ? `
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Account ID</span>
            <span class="invoice-meta-value" style="font-family: monospace; font-size: 14px;">${invoiceData.userId}</span>
          </div>
          ` : ''}
        </div>

        ${invoiceData.userName || invoiceData.userEmail || invoiceData.organizationName ? `
        <div class="invoice-meta" style="margin-top: 20px;">
          <div style="grid-column: 1 / -1; margin-bottom: 10px;">
            <h3 style="font-size: 16px; color: ${colors.primary}; margin: 0;">Bill To</h3>
          </div>
          ${invoiceData.userName ? `
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Name</span>
            <span class="invoice-meta-value">${invoiceData.userName}</span>
          </div>
          ` : ''}
          ${invoiceData.userEmail ? `
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Email</span>
            <span class="invoice-meta-value">${invoiceData.userEmail}</span>
          </div>
          ` : ''}
          ${invoiceData.organizationId ? `
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Organization ID</span>
            <span class="invoice-meta-value" style="font-family: monospace; font-size: 14px;">${invoiceData.organizationId}</span>
          </div>
          ` : ''}
          ${invoiceData.organizationName ? `
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Organization Name</span>
            <span class="invoice-meta-value">${invoiceData.organizationName}</span>
          </div>
          ` : ''}
        </div>
        ` : ''}

  ${invoiceData.title ? `<h3 style="margin-bottom: 20px; color: ${colors.cardForeground};">${invoiceData.title}</h3>` : ''}
  ${invoiceData.description ? `<p style="margin-bottom: 30px; color: ${colors.mutedForeground};">${invoiceData.description}</p>` : ''}

        <table>
          <thead>
            <tr>
              <th>Description</th>
              <th style="text-align: center;">Quantity</th>
              <th style="text-align: right;">Unit Price</th>
              <th style="text-align: right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHTML}
          </tbody>
        </table>

        <div class="totals">
          <div class="totals-section">
            <div class="totals-row">
              <span>Subtotal:</span>
              <span>$${formatSignedInvoiceAmount(invoiceData.subtotal, netDirection)}</span>
            </div>
            ${invoiceData.discount && invoiceData.discount > 0 ? `
            <div class="totals-row">
              <span>Discount:</span>
              <span>-$${formatInvoiceAmount(invoiceData.discount)}</span>
            </div>
            ` : ''}
            ${invoiceData.tax > 0 ? `
            <div class="totals-row">
              <span>Tax:</span>
              <span>$${formatInvoiceAmount(invoiceData.tax)}</span>
            </div>
            ` : ''}
            <div class="totals-row total">
              <span>Total:</span>
              <span>${invoiceData.currency} $${formatSignedInvoiceAmount(invoiceData.total, netDirection)}</span>
            </div>
          </div>
        </div>

        ${invoiceData.walletBalanceBefore != null || invoiceData.walletBalanceAfter != null ? `
        <div class="invoice-meta" style="margin-top: 20px;">
          ${invoiceData.walletBalanceBefore != null ? `
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Wallet Balance Before</span>
            <span class="invoice-meta-value">${invoiceData.currency} $${formatInvoiceAmount(invoiceData.walletBalanceBefore!)}</span>
          </div>
          ` : ''}
          ${invoiceData.walletBalanceAfter != null ? `
          <div class="invoice-meta-item">
            <span class="invoice-meta-label">Wallet Balance After</span>
            <span class="invoice-meta-value">${invoiceData.currency} $${formatInvoiceAmount(invoiceData.walletBalanceAfter!)}</span>
          </div>
          ` : ''}
        </div>
        ` : ''}

        <div style="text-align: right;">
          <span class="status-badge ${invoiceData.status}">${invoiceData.status.toUpperCase()}</span>
        </div>

        <div class="footer">
          <p style="margin: 10px 0; color: ${colors.cardForeground};">Thank you for your business with ${resolvedCompanyName}</p>
          <p style="margin: 10px 0; color: ${colors.mutedForeground};">This is an automated invoice. Please retain this document for your records.</p>
          <p style="margin: 10px 0; color: ${colors.mutedForeground};">Generated on ${new Date().toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' })}</p>
        </div>
      </div>
    </body>
    </html>
    `;

    return html;
  }

  /**
   * Create and store an invoice
   */
  static async createInvoice(
    organizationId: string,
    invoiceNumber: string,
    htmlContent: string,
    data: Record<string, unknown>,
    totalAmount: number,
    currency: string = 'USD',
    client?: PoolClient
  ): Promise<string> {
    try {
      await this.ensureInvoiceTable();

      const queryFn = client
        ? (text: string, params: unknown[]) => client.query(text, params)
        : (text: string, params: unknown[]) => query(text, params);

      const result = await queryFn(
        `INSERT INTO billing_invoices (
          organization_id,
          invoice_number,
          html_content,
          data,
          total_amount,
          currency,
          status,
          subtotal,
          tax_amount,
          discount_amount,
          tax_rate,
          amount_paid,
          issued_at,
          paid_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'paid', $5, 0, 0, 0, GREATEST($5::numeric, 0), NOW(), NOW())
        RETURNING id`,
        [organizationId, invoiceNumber, htmlContent, JSON.stringify(data), totalAmount, currency]
      );

      return result.rows[0].id;
    } catch (error) {
      console.error('Failed to create invoice:', error);
      throw error;
    }
  }

  /**
   * Get invoice by ID
   */
  static async getInvoice(invoiceId: string, organizationId: string) {
    try {
      await this.ensureInvoiceTable();

      const result = await query(
        `SELECT 
          id, 
          organization_id, 
          invoice_number, 
          html_content, 
          data, 
          total_amount, 
          currency,
          due_date,
          status,
          tax_rate,
          discount_amount,
          subtotal,
          tax_amount,
          amount_paid,
          notes,
          created_at, 
          updated_at
        FROM billing_invoices
        WHERE id = $1 AND organization_id = $2`,
        [invoiceId, organizationId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
      return {
        id: row.id,
        organizationId: row.organization_id,
        invoiceNumber: row.invoice_number,
        htmlContent: row.html_content,
        data,
        totalAmount: parseFloat(row.total_amount),
        currency: row.currency,
        dueDate: row.due_date ?? null,
        status: row.status ?? 'paid',
        netDirection: deriveInvoiceNetDirection(data, row.invoice_number),
        taxRate: row.tax_rate != null ? parseFloat(row.tax_rate) : 0,
        discountAmount: row.discount_amount != null ? parseFloat(row.discount_amount) : 0,
        subtotal: row.subtotal != null ? parseFloat(row.subtotal) : parseFloat(row.total_amount),
        taxAmount: row.tax_amount != null ? parseFloat(row.tax_amount) : 0,
        amountPaid: row.amount_paid != null ? parseFloat(row.amount_paid) : parseFloat(row.total_amount),
        notes: row.notes ?? null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    } catch (error) {
      console.error('Failed to get invoice:', error);
      return null;
    }
  }

  /**
   * Get invoice by ID (Admin - no organization check)
   */
  static async getInvoiceById(invoiceId: string) {
    try {
      await this.ensureInvoiceTable();

      const result = await query(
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
          bi.created_at, 
          bi.updated_at
        FROM billing_invoices bi
        LEFT JOIN organizations o ON o.id = bi.organization_id
        WHERE bi.id = $1`,
        [invoiceId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
      return {
        id: row.id,
        organizationId: row.organization_id,
        organizationName: row.organization_name,
        invoiceNumber: row.invoice_number,
        htmlContent: row.html_content,
        data,
        totalAmount: parseFloat(row.total_amount),
        currency: row.currency,
        dueDate: row.due_date ?? null,
        status: row.status ?? 'paid',
        netDirection: deriveInvoiceNetDirection(data, row.invoice_number),
        taxRate: row.tax_rate != null ? parseFloat(row.tax_rate) : 0,
        discountAmount: row.discount_amount != null ? parseFloat(row.discount_amount) : 0,
        subtotal: row.subtotal != null ? parseFloat(row.subtotal) : parseFloat(row.total_amount),
        taxAmount: row.tax_amount != null ? parseFloat(row.tax_amount) : 0,
        amountPaid: row.amount_paid != null ? parseFloat(row.amount_paid) : parseFloat(row.total_amount),
        notes: row.notes ?? null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    } catch (error) {
      console.error('Failed to get invoice by ID:', error);
      return null;
    }
  }

  /**
   * List invoices for organization. Optional filters are bound via NULL
   * sentinels against a static query text — no SQL composition, every value a
   * bound parameter ($1 org, $2 status, $3 LIKE prefix, $4-$7 NOT LIKE
   * prefixes, $8/$9 limit/offset).
   */
  static async listInvoices(
    organizationId: string,
    limit: number = 50,
    offset: number = 0,
    filters?: InvoiceListFilters,
  ) {
    try {
      await this.ensureInvoiceTable();

      const filterParams = buildInvoiceListFilterParams(filters);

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
          bi.amount_paid,
          bi.data,
          bi.created_at
        FROM billing_invoices bi
        LEFT JOIN organizations o ON o.id = bi.organization_id
        WHERE bi.organization_id = $1
          AND ($2::text IS NULL OR bi.status = $2)
          AND ($3::text IS NULL OR bi.invoice_number LIKE $3)
          AND ($4::text IS NULL OR bi.invoice_number NOT LIKE $4)
          AND ($5::text IS NULL OR bi.invoice_number NOT LIKE $5)
          AND ($6::text IS NULL OR bi.invoice_number NOT LIKE $6)
          AND ($7::text IS NULL OR bi.invoice_number NOT LIKE $7)
        ORDER BY bi.created_at DESC
        LIMIT $8 OFFSET $9`,
        [
          organizationId,
          filterParams[0],
          filterParams[1],
          filterParams[2],
          filterParams[3],
          filterParams[4],
          filterParams[5],
          limit,
          offset,
        ]
      );

      return result.rows.map(row => {
        const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
        return {
          id: row.id,
          organizationId: row.organization_id,
          organizationName: row.organization_name,
          invoiceNumber: row.invoice_number,
          totalAmount: parseFloat(row.total_amount),
          currency: row.currency,
          dueDate: row.due_date ?? null,
          status: row.status ?? 'paid',
          amountPaid: row.amount_paid != null ? parseFloat(row.amount_paid) : parseFloat(row.total_amount),
          netDirection: deriveInvoiceNetDirection(data, row.invoice_number),
          createdAt: row.created_at,
        };
      });
    } catch (error) {
      console.error('Failed to list invoices:', error);
      return [];
    }
  }

  /**
   * List all invoices (Admin)
   */
  static async listAllInvoices(limit: number = 50, offset: number = 0, userId?: string) {
    try {
      await this.ensureInvoiceTable();

      let orgId: string | null = null;

      if (userId) {
        // Find organization for user
        const orgResult = await query('SELECT id FROM organizations WHERE owner_id = $1', [userId]);
        if (orgResult.rows.length === 0) {
            return { invoices: [], total: 0 }; // User has no organization
        }
        orgId = orgResult.rows[0].id;
      }

      const [result, countResult] = await Promise.all([
        orgId
          ? query(
              'SELECT bi.id, bi.organization_id, o.name AS organization_name, bi.invoice_number, bi.total_amount, bi.currency, bi.due_date, bi.status, bi.amount_paid, bi.created_at FROM billing_invoices bi LEFT JOIN organizations o ON o.id = bi.organization_id WHERE bi.organization_id = $1 ORDER BY bi.created_at DESC LIMIT $2 OFFSET $3',
              [orgId, limit, offset]
            )
          : query(
              'SELECT bi.id, bi.organization_id, o.name AS organization_name, bi.invoice_number, bi.total_amount, bi.currency, bi.due_date, bi.status, bi.amount_paid, bi.created_at FROM billing_invoices bi LEFT JOIN organizations o ON o.id = bi.organization_id ORDER BY bi.created_at DESC LIMIT $1 OFFSET $2',
              [limit, offset]
            ),
        orgId
          ? query(
              'SELECT COUNT(*) AS total FROM billing_invoices bi WHERE bi.organization_id = $1',
              [orgId]
            )
          : query('SELECT COUNT(*) AS total FROM billing_invoices bi'),
      ]);

      return {
        invoices: result.rows.map(row => ({
          id: row.id,
          organizationId: row.organization_id,
          organizationName: row.organization_name,
          invoiceNumber: row.invoice_number,
          totalAmount: parseFloat(row.total_amount),
          currency: row.currency,
          dueDate: row.due_date ?? null,
          status: row.status ?? 'paid',
          amountPaid: row.amount_paid != null ? parseFloat(row.amount_paid) : parseFloat(row.total_amount),
          createdAt: row.created_at,
        })),
        total: parseInt(countResult.rows[0]?.total ?? '0', 10),
      };
    } catch (error) {
      console.error('Failed to list all invoices:', error);
      return { invoices: [], total: 0 };
    }
  }

  /**
   * Generate invoice from VPS billing cycles with itemized backup costs
   */
  static generateInvoiceFromBillingCycles(
    organizationId: string,
    billingCycles: Array<{
      vpsLabel: string;
      billingPeriodStart: Date;
      billingPeriodEnd: Date;
      hoursCharged: number;
      baseHourlyRate: number;
      backupHourlyRate: number;
      backupFrequency: string;
      totalAmount: number;
    }>,
    invoiceNumber: string,
    currency: string = 'USD',
    userId?: string,
    userName?: string,
    userEmail?: string,
    organizationName?: string
  ): InvoiceData {
    const items: InvoiceItem[] = [];

    // Group billing cycles by VPS and create separate line items for base and backup costs
    billingCycles.forEach(cycle => {
      const baseAmount = cycle.baseHourlyRate * cycle.hoursCharged;

      // Add base VPS cost line item
      items.push({
        description: `${cycle.vpsLabel} - VPS Service (${cycle.hoursCharged}h)`,
        quantity: cycle.hoursCharged,
        unitPrice: cycle.baseHourlyRate,
        amount: baseAmount,
      });

      // Add backup cost line item if backups are enabled
      if (cycle.backupHourlyRate > 0 && cycle.backupFrequency !== 'none') {
        const backupAmount = cycle.backupHourlyRate * cycle.hoursCharged;
        const frequencyLabel = cycle.backupFrequency === 'daily' ? 'Daily' : 'Weekly';

        items.push({
          description: `${cycle.vpsLabel} - ${frequencyLabel} Backups (${cycle.hoursCharged}h)`,
          quantity: cycle.hoursCharged,
          unitPrice: cycle.backupHourlyRate,
          amount: backupAmount,
        });
      }
    });

    const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
    const tax = 0;
    const total = subtotal + tax;

    const periodStart = billingCycles.length > 0
      ? billingCycles[billingCycles.length - 1].billingPeriodStart
      : new Date();
    const periodEnd = billingCycles.length > 0
      ? billingCycles[0].billingPeriodEnd
      : new Date();

    return {
      id: `inv-${Date.now()}`,
      invoiceNumber,
      organizationId,
      userId,
      userName,
      userEmail,
      organizationName,
      title: 'VPS Billing Statement',
      description: `Hourly VPS billing from ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`,
      items,
      subtotal,
      tax,
      total,
      currency,
      createdAt: new Date(),
      status: 'issued',
    };
  }

  /**
   * Generate invoice from Enhance hosting billing cycles.
   */
  static generateInvoiceFromHostingCycles(
    organizationId: string,
    billingCycles: Array<{
      domain: string;
      planName: string;
      cycleType: string;
      periodStart: Date;
      periodEnd: Date;
      amount: number;
    }>,
    invoiceNumber: string,
    currency: string = 'USD',
    userId?: string,
    userName?: string,
    userEmail?: string,
    organizationName?: string
  ): InvoiceData {
    const items: InvoiceItem[] = billingCycles.map(cycle => ({
      description: `${cycle.domain} - ${cycle.planName} (${cycle.cycleType} hosting, ${cycle.periodStart.toLocaleDateString()} to ${cycle.periodEnd.toLocaleDateString()})`,
      quantity: 1,
      unitPrice: cycle.amount,
      amount: cycle.amount,
    }));

    const subtotal = Number(items.reduce((sum, item) => sum + item.amount, 0).toFixed(6));
    const tax = 0;
    const total = subtotal + tax;
    const periodStart = billingCycles.length > 0
      ? billingCycles.reduce((earliest, cycle) => (
          cycle.periodStart < earliest ? cycle.periodStart : earliest
        ), billingCycles[0].periodStart)
      : new Date();
    const periodEnd = billingCycles.length > 0
      ? billingCycles.reduce((latest, cycle) => (
          cycle.periodEnd > latest ? cycle.periodEnd : latest
        ), billingCycles[0].periodEnd)
      : new Date();

    return {
      id: `inv-${Date.now()}`,
      invoiceNumber,
      organizationId,
      userId,
      userName,
      userEmail,
      organizationName,
      title: 'Enhance Hosting Billing Statement',
      description: `Enhance hosting billing from ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}`,
      items,
      subtotal,
      tax,
      total,
      currency,
      createdAt: new Date(),
      status: 'paid',
    };
  }

  /**
   * Generate invoice from payment transactions
   */
  static generateInvoiceFromTransactions(
    organizationId: string,
    transactions: Array<{ description?: string; amount: string | number; currency?: string; createdAt?: string }>,
    invoiceNumber: string,
    userId?: string,
    userName?: string,
    userEmail?: string,
    organizationName?: string
  ): InvoiceData {
    const detectedCurrency = transactions.find(
      tx => typeof tx.currency === 'string' && tx.currency.trim().length > 0
    )?.currency || 'USD';
    const currency = detectedCurrency.toUpperCase();

    const items: InvoiceItem[] = transactions.map(tx => {
      const amountRaw = typeof tx.amount === 'string' ? parseFloat(tx.amount) : Number(tx.amount ?? 0);
      const signed = Number.isFinite(amountRaw) ? amountRaw : 0;
      const lineAmount = Math.abs(signed);
      const lineKind: InvoiceLineKind = signed < 0 ? 'charge' : signed > 0 ? 'credit' : 'adjustment';
      const kindLabel = lineKind === 'charge' ? 'Charge' : lineKind === 'credit' ? 'Credit' : 'Adjustment';
      const baseDescription = tx.description || 'Wallet transaction';
      return {
        description: baseDescription.startsWith('Charge:') || baseDescription.startsWith('Credit:')
          ? baseDescription
          : `${kindLabel}: ${baseDescription}`,
        quantity: 1,
        unitPrice: lineAmount,
        amount: lineAmount,
        kind: lineKind,
      };
    });

    // Ledger: debits are negative, credits positive. Invoice total is a
    // non-negative magnitude: |net| = |sum(signed)|. Line descriptions keep
    // the Credit:/Charge: distinction, `kind` carries it machine-readably,
    // and `netDirection` records which way the net moved the wallet. (Before
    // migration 201 this stored −sum(signed) "net spend", which made
    // credit-only receipts — wallet top-ups — persist a negative total.)
    const signedSum = transactions.reduce((sum, tx) => {
      const amountRaw = typeof tx.amount === 'string' ? parseFloat(tx.amount) : Number(tx.amount ?? 0);
      return sum + (Number.isFinite(amountRaw) ? amountRaw : 0);
    }, 0);
    const subtotal = Number(Math.abs(signedSum).toFixed(6));
    const tax = 0;
    const total = subtotal;
    const netDirection: InvoiceNetDirection =
      signedSum < 0 ? 'debit' : signedSum > 0 ? 'credit' : 'neutral';

    return {
      id: `inv-${Date.now()}`,
      invoiceNumber,
      organizationId,
      userId,
      userName,
      userEmail,
      organizationName,
      title: 'Billing Statement',
      description: `Payment transactions from ${transactions[transactions.length - 1]?.createdAt || 'unknown'} to ${transactions[0]?.createdAt || 'unknown'}`,
      items,
      subtotal,
      tax,
      total,
      currency,
      createdAt: new Date(),
      status: 'issued',
      netDirection,
    };
  }
}
