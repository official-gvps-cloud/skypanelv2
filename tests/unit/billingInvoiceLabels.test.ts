/**
 * Unit tests for the invoice badge/label helpers in
 * src/components/billing/billingStatus.tsx — the pure mappers that drive the
 * customer /billing "Invoices" tab (Type column + Status column) and must stay
 * in sync with the invoice-number prefixes generated server-side
 * (api/services/invoiceService.ts INVOICE_TYPE_PREFIXES) and the status set
 * constrained by migrations/184_invoice_line_items.sql.
 */

import { describe, expect, it } from "vitest";

import {
  invoiceStatusLabel,
  invoiceStatusVariant,
  invoiceTypeLabel,
} from "../../src/components/billing/billingStatus";

describe("invoiceTypeLabel", () => {
  it("maps the INV-DAILY- prefix to Daily Usage", () => {
    expect(invoiceTypeLabel("INV-DAILY-1717171717-ab12cd34")).toBe(
      "Daily Usage",
    );
  });

  it("maps the INV-HOST- prefix to Hosting", () => {
    expect(invoiceTypeLabel("INV-HOST-1717171717")).toBe("Hosting");
  });

  it("maps the INV-TXN- prefix to Transaction", () => {
    expect(invoiceTypeLabel("INV-TXN-1717171717")).toBe("Transaction");
  });

  it("maps the INV-SVC- prefix to Service", () => {
    expect(invoiceTypeLabel("INV-SVC-1717171717")).toBe("Service");
  });

  it("maps generic INV-<ts> receipts to Invoice", () => {
    expect(invoiceTypeLabel("INV-1717171717")).toBe("Invoice");
  });

  it("is case-insensitive on the prefix", () => {
    expect(invoiceTypeLabel("inv-daily-123")).toBe("Daily Usage");
    expect(invoiceTypeLabel("inv-txn-123")).toBe("Transaction");
  });

  it("falls back to Invoice for empty or unrecognized numbers", () => {
    expect(invoiceTypeLabel("")).toBe("Invoice");
    expect(invoiceTypeLabel("WEIRD-1")).toBe("Invoice");
  });

  it("tolerates undefined-ish input without throwing", () => {
    // The component guards with (invoiceNumber ?? "") — pass through the same
    // coercion contract.
    expect(invoiceTypeLabel(undefined as unknown as string)).toBe("Invoice");
  });

  it("recognizes every prefix advertised by the backend filter map", () => {
    // Mirrors api/services/invoiceService.ts INVOICE_TYPE_PREFIXES — if a new
    // prefix is added server-side, this list (and invoiceTypeLabel) must grow
    // with it or the tab's Type column falls back to "Invoice".
    const prefixes = ["INV-DAILY-", "INV-HOST-", "INV-TXN-", "INV-SVC-"];
    const expected = ["Daily Usage", "Hosting", "Transaction", "Service"];
    prefixes.forEach((p, i) => {
      expect(invoiceTypeLabel(`${p}1`)).toBe(expected[i]);
    });
  });
});

describe("invoiceStatusVariant", () => {
  it("covers all six statuses allowed by billing_invoices.status", () => {
    // Check constraint (migrations/184_invoice_line_items.sql): draft, issued,
    // partial, paid, cancelled, overdue.
    expect(invoiceStatusVariant("draft")).toBe("warning-light");
    expect(invoiceStatusVariant("issued")).toBe("primary-light");
    expect(invoiceStatusVariant("partial")).toBe("info-light");
    expect(invoiceStatusVariant("paid")).toBe("success-light");
    expect(invoiceStatusVariant("cancelled")).toBe("destructive-light");
    expect(invoiceStatusVariant("overdue")).toBe("destructive-light");
  });

  it("is case-insensitive", () => {
    expect(invoiceStatusVariant("PAID")).toBe("success-light");
    expect(invoiceStatusVariant("Overdue")).toBe("destructive-light");
  });

  it("falls back to outline for unknown statuses", () => {
    expect(invoiceStatusVariant("mystery")).toBe("outline");
    expect(invoiceStatusVariant("")).toBe("outline");
  });
});

describe("invoiceStatusLabel", () => {
  it("renders Title Case for known statuses", () => {
    expect(invoiceStatusLabel("paid")).toBe("Paid");
    expect(invoiceStatusLabel("PAID")).toBe("Paid");
    expect(invoiceStatusLabel("issued")).toBe("Issued");
    expect(invoiceStatusLabel("overdue")).toBe("Overdue");
  });

  it("falls back to Unknown for empty status", () => {
    expect(invoiceStatusLabel("")).toBe("Unknown");
  });
});
