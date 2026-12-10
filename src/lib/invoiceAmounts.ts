/**
 * Invoice amount signage helpers (pure — no React/DOM imports, unit-tested
 * under tests/unit/invoiceAmounts.test.ts).
 *
 * Invoice line amounts and totals arrive from the API as non-negative
 * magnitudes (migration 201); the wallet direction — money added vs money
 * deducted — is carried by the per-item `kind` field on new invoices and by
 * the legacy `Charge:` / `Credit:` / `Adjustment:` description prefix every
 * stored invoice already has. These helpers restore the sign and map it to
 * theme colors: credits render `+` in success green, charges render `-` in
 * destructive red, adjustments/zero render unsigned and neutral — matching
 * the wallet-transactions color convention.
 */

/** Wallet direction of a single invoice line. */
export type InvoiceLineKind = "credit" | "charge" | "adjustment";

/** Net wallet impact of a whole invoice. */
export type InvoiceNetDirection = "credit" | "debit" | "neutral";

/** Display tone used to pick a sign prefix and text color. */
export type AmountTone = "credit" | "charge" | "neutral";

export interface LineKindSource {
  kind?: string;
  description?: string;
}

/**
 * Resolve a line item's wallet direction. The machine-readable `kind` field
 * wins; legacy rows fall back to the `Charge:` / `Credit:` / `Adjustment:`
 * description prefix; prefix-less lines (INV-SVC / INV-HOST cycle
 * statements) are charges by construction.
 */
export function lineKindOf(
  item: LineKindSource | null | undefined,
): InvoiceLineKind {
  const kind = typeof item?.kind === "string" ? item.kind.toLowerCase() : "";
  if (kind === "charge" || kind === "credit" || kind === "adjustment") {
    return kind;
  }
  const description =
    typeof item?.description === "string" ? item.description : "";
  if (description.startsWith("Credit:")) return "credit";
  if (description.startsWith("Adjustment:")) return "adjustment";
  return "charge";
}

/** Signed wallet impact of a line's magnitude: credits +, charges -, adjustments 0. */
export function signedLineAmount(
  item: (LineKindSource & { amount?: number | null }) | null | undefined,
): number {
  const raw = Number(item?.amount ?? 0);
  const magnitude = Number.isFinite(raw) ? Math.abs(raw) : 0;
  const kind = lineKindOf(item);
  if (kind === "credit") return magnitude;
  if (kind === "charge") return magnitude === 0 ? 0 : -magnitude;
  return 0;
}

/**
 * Derive an invoice's net wallet direction client-side: the stored
 * `data.netDirection` flag wins; otherwise net the line items' signed
 * magnitudes. Invoices without items resolve neutral (callers with only a
 * list row should use the API-provided netDirection instead).
 */
export function netDirectionOf(
  items: Array<LineKindSource & { amount?: number | null }> | null | undefined,
  dataNetDirection?: string | null,
): InvoiceNetDirection {
  const stored =
    typeof dataNetDirection === "string" ? dataNetDirection.toLowerCase() : "";
  if (stored === "credit" || stored === "debit" || stored === "neutral") {
    return stored;
  }
  let net = 0;
  for (const item of items ?? []) {
    net += signedLineAmount(item);
  }
  if (net > 0) return "credit";
  if (net < 0) return "debit";
  return "neutral";
}

/** Display tone for an amount: zero values are always neutral (no `-0`). */
export function amountTone(
  direction: InvoiceNetDirection | InvoiceLineKind,
  amount?: number | null,
): AmountTone {
  const magnitude = Math.abs(Number(amount ?? 0));
  if (!Number.isFinite(magnitude) || magnitude === 0) return "neutral";
  if (direction === "credit") return "credit";
  if (direction === "charge" || direction === "debit") return "charge";
  return "neutral";
}

/** Theme text color for a tone — success green for credits, destructive red for charges. */
export function amountClassName(tone: AmountTone): string {
  if (tone === "credit") return "text-success";
  if (tone === "charge") return "text-destructive";
  return "text-foreground";
}

/** Sign prefix for a tone; neutral amounts carry no sign. */
export function amountSign(tone: AmountTone): string {
  if (tone === "credit") return "+";
  if (tone === "charge") return "-";
  return "";
}

/**
 * Render a magnitude with its wallet-direction sign using the caller's
 * formatter: `+`/`-` prefixed for credits/charges, verbatim when neutral.
 * Zero never carries a sign (no `-$0.000000`).
 */
export function signedAmountText(
  amount: number | null | undefined,
  tone: AmountTone,
  format: (magnitude: number) => string,
): string {
  const magnitude = Math.abs(Number(amount ?? 0)) || 0;
  if (magnitude === 0) return format(0);
  return `${amountSign(tone)}${format(magnitude)}`;
}
