import path from "path";
import fs from "fs";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { config } from "../config/index.js";

/**
 * Ticket attachment storage + filename helpers.
 *
 * Customer uploads were removed (BitNinja + the strict customer validator
 * `attachmentUpload` are gone). What
 * remains is the admin-only path: staff are trusted to upload any of the
 * extensions in ADMIN_ALLOWED_EXT. The safety control is NOT the extension
 * allowlist — it's the download route, which forces
 * Content-Disposition: attachment, sets X-Content-Type-Options: nosniff, and
 * only permits inline rendering of raster images via isInlineSafeMimeType().
 *
 * The MIME allowlist, magic-byte, polyglot, decompression-bomb and EXIF-strip
 * helpers that previously gated customer uploads were deleted alongside
 * `attachmentUpload` because they had zero remaining callers.
 */

/** Upload directory for support ticket attachments. */
export const TICKET_UPLOAD_DIR = path.resolve(config.UPLOAD_PATH, "support-tickets");
if (!fs.existsSync(TICKET_UPLOAD_DIR)) {
  fs.mkdirSync(TICKET_UPLOAD_DIR, { recursive: true });
}

/**
 * Strip NUL and control characters (C0 range + DEL) from a user-supplied
 * filename so it is safe to store in the DB and echo in a Content-Disposition
 * header. Does NOT touch path separators — those are handled separately by
 * {@link resolveTicketAttachmentPath}.
 */
export function sanitizeFileNameForHeader(fileName: string): string {
  return String(fileName).replace(/[\u0000-\u001F\u007F]/g, "").replace(/"/g, "'").trim();
}

/**
 * Resolve a stored filename (storage_key) to a safe absolute path (no traversal).
 * Rejects any name that is altered by path.basename or contains NUL bytes.
 */
export function resolveTicketAttachmentPath(storedName: string): string | null {
  const name = String(storedName);
  // Reject NUL bytes outright — they must never reach the filesystem.
  if (name.indexOf("\u0000") !== -1) return null;
  const normalized = path.basename(name);
  if (!normalized || normalized !== name || normalized === "." || normalized === "..") {
    return null;
  }
  return path.join(TICKET_UPLOAD_DIR, normalized);
}

/** MIME types that are safe to serve with Content-Disposition: inline. */
const INLINE_SAFE_MIME_TYPES = new Set([
  "image/png", "image/jpeg", "image/gif",
]);

/** Is this MIME type allowed to be rendered inline (raster image only)? */
export function isInlineSafeMimeType(mimeType: string | null | undefined): boolean {
  return !!mimeType && INLINE_SAFE_MIME_TYPES.has(mimeType.toLowerCase());
}

/**
 * Content-Disposition for ticket attachment downloads.
 * Inline only when the client requested `disposition=inline` **and** the MIME
 * is a safe raster image (png/jpeg/gif). Everything else is forced to
 * `attachment` so untrusted content cannot render in-origin.
 */
export function resolveAttachmentDisposition(
  dispositionQuery: unknown,
  mimeType: string | null | undefined,
): "inline" | "attachment" {
  return dispositionQuery === "inline" && isInlineSafeMimeType(mimeType)
    ? "inline"
    : "attachment";
}

/**
 * Admin-only upload middleware. Admins are staff-trusted, so they may upload
 * ANY file type/extension (PDFs, zip archives, logs, binaries, etc.). Only the
 * global size limit and per-ticket quota still apply. The original extension
 * is preserved on disk so the file downloads with the same name the admin
 * uploaded.
 *
 * On-disk filename keeps the client's original extension but the file is still
 * stored under a UUID prefix and served via the authenticated download route
 * (Content-Disposition: attachment for non-image types), so it cannot execute
 * in-origin.
 */
const ADMIN_ALLOWED_EXT = new Set([
  // Inert / text
  "txt", "log", "csv", "md", "json", "yaml", "yml", "xml", "tsv",
  // Documents
  "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf",
  // Images
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "tiff", "svg", "ico", "psd", "ai",
  // Audio / video
  "mp3", "wav", "ogg", "flac", "mp4", "mov", "avi", "mkv", "webm", "m4a",
  // Archives
  "zip", "tar", "gz", "bz2", "7z", "rar", "xz",
  // Code / configs (text)
  "js", "ts", "tsx", "jsx", "py", "rb", "go", "rs", "java", "c", "cpp", "h",
  "sh", "bash", "zsh", "ps1", "bat", "cmd", "sql", "conf", "ini", "env",
  "html", "htm", "css", "scss", "less", "vue", "php",
  // Data
  "sqlite", "db", "bak",
]);

/** Sanitize an admin-supplied filename to a safe extension (lowercased, no dots). */
function adminExtFromName(originalname: string): string {
  const raw = path.extname(originalname || "").toLowerCase().replace(/^\./, "");
  if (!raw) return "";
  // Reject overly long / multi-dot extensions; accept only known-good suffixes.
  if (raw.length > 8 || !ADMIN_ALLOWED_EXT.has(raw)) return "";
  return `.${raw}`;
}

export const adminAttachmentUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, TICKET_UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const uniqueId = uuidv4();
      // Preserve the admin's extension (validated against ADMIN_ALLOWED_EXT
      // above) so the downloaded file keeps the right suffix. Unknown
      // extensions fall back to a bare UUID.
      const ext = adminExtFromName(file.originalname);
      cb(null, `${uniqueId}${ext}`);
    },
  }),
  // No fileFilter. NOTE: ADMIN_ALLOWED_EXT deliberately PERMITS executable-ish
  // suffixes (.html/.svg/.php/.sh/.bat/.ps1/.exe-by-name, etc.) because staff
  // routinely upload code/configs as support artifacts. The extension on disk
  // is NOT a safety control — downloads are safe because the download route
  // forces Content-Disposition: attachment, sets X-Content-Type-Options:
  // nosniff, and only allows inline display for raster images via
  // isInlineSafeMimeType(). That's the actual XSS mitigation, not the allowlist.
  limits: { fileSize: config.MAX_FILE_SIZE },
});

// Malware-scan gating was removed with the BitNinja integration — admin uploads
// are staff-trusted, so every attachment is immediately downloadable.
