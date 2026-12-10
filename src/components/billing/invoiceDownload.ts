/**
 * Shared invoice PDF download helper.
 *
 * GET /api/invoices/:id/download returns application/pdf with a
 * Content-Disposition attachment header, so the body is fetched through
 * apiClient.getBlob (fetch + credentials under the hood) and piped through an
 * object-URL anchor click. Unlike a raw fetch, failures go through
 * apiClient's response handler: the server's error message surfaces (404
 * "Invoice not found", 403 "Insufficient permissions", …) and a 401 from an
 * expired session triggers the standard auto-logout instead of a misleading
 * retry hint. Callers wrap the returned promise in `toast.promise(...)` for
 * loading/success/error feedback.
 */

import { apiClient } from "@/lib/api";

/** Sanitize a download filename (defense against header/paths/XSS oddities). */
const sanitizeFilename = (name: string) =>
  name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");

export async function downloadInvoicePdf(
  id: string,
  invoiceNumber: string,
): Promise<string> {
  const { blob } = await apiClient.getBlob(`/invoices/${id}/download`);

  const safeFilename = sanitizeFilename(`invoice-${invoiceNumber || id}.pdf`);

  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);

  // Resolve with the invoice number so toast.promise can name the file.
  return invoiceNumber || id;
}
