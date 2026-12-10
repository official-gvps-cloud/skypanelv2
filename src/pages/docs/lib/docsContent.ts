import DOMPurify from "dompurify";
import { BRAND_NAME } from "@/lib/brand";

export interface DocHeading {
  id: string;
  text: string;
  level: number;
}

export function formatRelativeDate(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "today";
  if (diffDays === 1) return "yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 30) {
    const weeks = Math.floor(diffDays / 7);
    return `${weeks} week${weeks > 1 ? "s" : ""} ago`;
  }
  if (diffDays < 365) {
    const months = Math.floor(diffDays / 30);
    return `${months} month${months > 1 ? "s" : ""} ago`;
  }
  const years = Math.floor(diffDays / 365);
  return `${years} year${years > 1 ? "s" : ""} ago`;
}

export function estimateReadingTime(content: string | null | undefined): number {
  if (!content) return 1;
  const text = content.replace(/<[^>]*>/g, "");
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatMemory(mb: number): string {
  if (!Number.isFinite(mb)) return "0 MB";
  if (mb >= 1024) return `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB`;
  return `${mb} MB`;
}

export function formatStorage(mb: number): string {
  const gb = mb / 1024;
  if (!Number.isFinite(gb)) return "0 GB";
  if (gb >= 1024) return `${(gb / 1024).toFixed(1)} TB`;
  if (gb === Math.floor(gb)) return `${gb} GB`;
  return `${gb.toFixed(1)} GB`;
}

export function formatTransfer(gb: number): string {
  if (!Number.isFinite(gb)) return "0 GB";
  if (gb >= 1024) return `${(gb / 1024).toFixed(0)} TB`;
  return `${gb} GB`;
}

export function formatMonthlyPrice(amount: number): string {
  if (!Number.isFinite(amount)) return "$0.00";
  return `$${amount.toFixed(2)}`;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/**
 * Extract h2/h3 headings from an HTML string for the on-page TOC.
 */
export function extractHeadings(html: string): DocHeading[] {
  const headings: DocHeading[] = [];
  const regex = /<h([2-3])[^>]*>(.*?)<\/h\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const level = parseInt(match[1], 10);
    const text = match[2].replace(/<[^>]*>/g, "").trim();
    if (!text) continue;
    const id = slugifyHeading(text);
    headings.push({ id, text, level });
  }
  return headings;
}

/**
 * Sanitize a documentation article body and inject deterministic ids on h2/h3
 * so the right-rail TOC and scroll-spy can target them.
 */
export function renderDocHtml(raw: string | null | undefined): string {
  if (!raw) return "";
  const platformUrl =
    typeof window !== "undefined" ? window.location.origin : "";
  const replacedPlatform = raw.replace(/\{\{PLATFORM_URL\}\}/g, platformUrl);
  // Substitute the company/brand name so doc content can reference the live
  // brand the same way the rest of the app does (src/lib/brand.ts). Mirrors
  // the {{PLATFORM_URL}} pattern above and runs before DOMPurify.
  const replacedBrand = replacedPlatform.replace(
    /\{\{COMPANY_NAME\}\}/g,
    BRAND_NAME,
  );
  const withIds = replacedBrand.replace(
    /<h([2-3])([^>]*)>(.*?)<\/h\1>/gi,
    (_match, level: string, attrs: string, content: string) => {
      const text = content.replace(/<[^>]*>/g, "").trim();
      const id = slugifyHeading(text);
      return `<h${level} id="${id}"${attrs}>${content}</h${level}>`;
    },
  );
  return DOMPurify.sanitize(withIds);
}
