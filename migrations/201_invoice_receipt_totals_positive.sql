-- Migration 201: normalize negative invoice totals to positive magnitudes
--
-- InvoiceService.generateInvoiceFromTransactions used to store the invoice
-- total as −sum(signed ledger amounts) ("net spend"). Debit-only statements
-- (INV-DAILY, charge receipts) came out positive, but credit-only receipts —
-- wallet top-ups (PayPal-era and PayRam) and credit adjustments — persisted
-- total_amount/subtotal < 0 while their line items were stored as absolute
-- values, so receipts rendered "line item +$102.49, total −$102.49".
-- The generator now stores |net| (see invoiceService.ts); this migration
-- normalizes existing rows the same way.
--
-- amount_paid is raised to match the new total so these receipts remain
-- fully 'paid' under deriveInvoiceStatus / balanceDue recompute in
-- invoiceLedgerService (they were inserted with amount_paid = 0 because of
-- GREATEST(negative, 0)). html_content keeps the stale signed totals baked
-- in: it is only a fallback render (the portal, list views and PDFs render
-- from total_amount / data) and is regenerated on any admin invoice edit.

UPDATE billing_invoices
SET total_amount = ABS(total_amount),
    subtotal = ABS(COALESCE(subtotal, total_amount)),
    amount_paid = GREATEST(COALESCE(amount_paid, 0), ABS(total_amount)),
    data = jsonb_set(
      jsonb_set(
        data,
        '{total}',
        to_jsonb(ABS(COALESCE((data->>'total')::numeric, total_amount)))
      ),
      '{subtotal}',
      to_jsonb(ABS(COALESCE((data->>'subtotal')::numeric, (data->>'total')::numeric, total_amount)))
    )
WHERE total_amount < 0;
