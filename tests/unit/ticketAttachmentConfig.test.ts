/**
 * Unit tests for the live ticket-attachment helpers.
 *
 * The strict customer-upload validator (`attachmentUpload`) plus its
 * MIME / magic-byte / polyglot / EXIF / decompression-bomb helpers were
 * deleted with the BitNinja removal.
 * What remains under test here is the code the admin upload + download
 * routes actually call: filename sanitization, path resolution, the
 * inline-MIME gate, and Content-Disposition selection.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  sanitizeFileNameForHeader,
  resolveTicketAttachmentPath,
  isInlineSafeMimeType,
  resolveAttachmentDisposition,
  TICKET_UPLOAD_DIR,
} from "../../api/lib/ticketAttachmentConfig.js";

describe("sanitizeFileNameForHeader", () => {
  it("strips C0 control characters and DEL", () => {
    expect(sanitizeFileNameForHeader("a\u0000b\u0001c\u007Fd")).toBe("abcd");
  });

  it("escapes embedded double quotes", () => {
    expect(sanitizeFileNameForHeader('evil".png')).toBe("evil'.png");
  });

  it("trims surrounding whitespace", () => {
    expect(sanitizeFileNameForHeader("  report.pdf  ")).toBe("report.pdf");
  });

  it("preserves normal filenames", () => {
    expect(sanitizeFileNameForHeader("screenshot 2024-01-01.png")).toBe(
      "screenshot 2024-01-01.png",
    );
  });
});

describe("resolveTicketAttachmentPath", () => {
  it("rejects path traversal via ../ segments", () => {
    expect(resolveTicketAttachmentPath("../etc/passwd")).toBeNull();
    expect(resolveTicketAttachmentPath("../../secret")).toBeNull();
    expect(resolveTicketAttachmentPath("foo/../../../etc/passwd")).toBeNull();
    expect(resolveTicketAttachmentPath("subdir/../escape.png")).toBeNull();
  });

  it("rejects absolute paths", () => {
    expect(resolveTicketAttachmentPath("/etc/passwd")).toBeNull();
    expect(resolveTicketAttachmentPath("/var/www/secret.png")).toBeNull();
  });

  it("rejects NUL bytes", () => {
    expect(resolveTicketAttachmentPath("file\u0000.png")).toBeNull();
    expect(resolveTicketAttachmentPath("\u0000")).toBeNull();
  });

  it("rejects . and ..", () => {
    expect(resolveTicketAttachmentPath(".")).toBeNull();
    expect(resolveTicketAttachmentPath("..")).toBeNull();
  });

  it("rejects empty and path-only names", () => {
    expect(resolveTicketAttachmentPath("")).toBeNull();
    expect(resolveTicketAttachmentPath("foo/bar.png")).toBeNull();
  });

  it("resolves a plain basename under the ticket upload dir", () => {
    const resolved = resolveTicketAttachmentPath("uuid-file.png");
    expect(resolved).toBe(path.join(TICKET_UPLOAD_DIR, "uuid-file.png"));
  });
});

describe("isInlineSafeMimeType", () => {
  it("only allows raster png/jpeg/gif", () => {
    expect(isInlineSafeMimeType("image/png")).toBe(true);
    expect(isInlineSafeMimeType("image/jpeg")).toBe(true);
    expect(isInlineSafeMimeType("image/gif")).toBe(true);
  });

  it("is case-insensitive for allowed raster types", () => {
    expect(isInlineSafeMimeType("IMAGE/PNG")).toBe(true);
    expect(isInlineSafeMimeType("Image/Jpeg")).toBe(true);
    expect(isInlineSafeMimeType("IMAGE/GIF")).toBe(true);
  });

  it("rejects non-raster and dangerous types", () => {
    expect(isInlineSafeMimeType("image/webp")).toBe(false);
    expect(isInlineSafeMimeType("image/svg+xml")).toBe(false);
    expect(isInlineSafeMimeType("image/jpg")).toBe(false); // only image/jpeg
    expect(isInlineSafeMimeType("text/html")).toBe(false);
    expect(isInlineSafeMimeType("application/pdf")).toBe(false);
    expect(isInlineSafeMimeType("application/javascript")).toBe(false);
    expect(isInlineSafeMimeType("text/javascript")).toBe(false);
    expect(isInlineSafeMimeType("image/x-icon")).toBe(false);
  });

  it("rejects null/undefined/empty", () => {
    expect(isInlineSafeMimeType(null)).toBe(false);
    expect(isInlineSafeMimeType(undefined)).toBe(false);
    expect(isInlineSafeMimeType("")).toBe(false);
  });
});

describe("resolveAttachmentDisposition", () => {
  it("is inline only when disposition=inline AND mime is raster", () => {
    expect(resolveAttachmentDisposition("inline", "image/png")).toBe("inline");
    expect(resolveAttachmentDisposition("inline", "image/jpeg")).toBe("inline");
    expect(resolveAttachmentDisposition("inline", "image/gif")).toBe("inline");
    expect(resolveAttachmentDisposition("inline", "IMAGE/PNG")).toBe("inline");
  });

  it("forces attachment when mime is not a safe raster", () => {
    expect(resolveAttachmentDisposition("inline", "image/svg+xml")).toBe("attachment");
    expect(resolveAttachmentDisposition("inline", "image/webp")).toBe("attachment");
    expect(resolveAttachmentDisposition("inline", "application/pdf")).toBe("attachment");
    expect(resolveAttachmentDisposition("inline", "text/html")).toBe("attachment");
    expect(resolveAttachmentDisposition("inline", null)).toBe("attachment");
    expect(resolveAttachmentDisposition("inline", undefined)).toBe("attachment");
  });

  it("forces attachment when disposition is not exactly inline", () => {
    expect(resolveAttachmentDisposition(undefined, "image/png")).toBe("attachment");
    expect(resolveAttachmentDisposition(null, "image/png")).toBe("attachment");
    expect(resolveAttachmentDisposition("attachment", "image/png")).toBe("attachment");
    expect(resolveAttachmentDisposition("INLINE", "image/png")).toBe("attachment");
    expect(resolveAttachmentDisposition("", "image/png")).toBe("attachment");
    // Express can yield arrays for repeated query keys — only the string "inline" counts.
    expect(resolveAttachmentDisposition(["inline"], "image/png")).toBe("attachment");
  });
});
