/**
 * Raster image upload/serve helpers.
 *
 * Extension is derived from sniffed magic bytes when available, otherwise from
 * the declared MIME type — never from `originalname` — so a `.png` renamed to
 * `.html` (or vice versa) cannot spoof the on-disk extension used by public
 * asset routes.
 */
import fs from 'fs';
import path from 'path';

/** MIME → fixed extension for brand/blog raster uploads. */
export const RASTER_MIME_TO_EXT: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
};

/** Extension → Content-Type for public raster serve (nosniff). */
export const RASTER_EXT_TO_CONTENT_TYPE: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

export function extensionForRasterMime(mimetype: string): string | null {
  const ext = RASTER_MIME_TO_EXT[String(mimetype || '').toLowerCase()];
  return ext ?? null;
}

export function contentTypeForRasterFilename(filename: string): string | null {
  const ext = path.extname(filename).toLowerCase();
  return RASTER_EXT_TO_CONTENT_TYPE[ext] ?? null;
}

/** Brand logo/favicon allowlist (no SVG — stored XSS risk). */
export const BRAND_RASTER_MIMES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
] as const;

/** Blog cover allowlist. */
export const BLOG_RASTER_MIMES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
] as const;

/**
 * Canonical MIME families for declared-vs-sniffed comparison.
 * image/jpg → image/jpeg; both icon vendor types → image/x-icon.
 */
export function canonicalRasterMime(mimetype: string): string {
  const m = String(mimetype || '').toLowerCase().trim();
  if (m === 'image/jpg') return 'image/jpeg';
  if (m === 'image/vnd.microsoft.icon') return 'image/x-icon';
  return m;
}

/**
 * Detect raster MIME from magic bytes. Returns null when the buffer is not a
 * recognized PNG / JPEG / GIF / WebP / ICO payload.
 */
export function sniffRasterMime(buffer: Buffer): string | null {
  if (!buffer || buffer.length < 3) return null;

  // JPEG: FF D8 FF (check early — only needs 3 bytes)
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // ICO: 00 00 01 00
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x00 &&
    buffer[1] === 0x00 &&
    buffer[2] === 0x01 &&
    buffer[3] === 0x00
  ) {
    return 'image/x-icon';
  }

  // GIF87a / GIF89a
  if (
    buffer.length >= 6 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return 'image/gif';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export class RasterUploadValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RasterUploadValidationError';
  }
}

export interface AssertRasterUploadOptions {
  /** Client-declared MIME (multer file.mimetype). */
  declaredMime: string;
  /** Absolute path to the on-disk upload. */
  filePath: string;
  /** Allowlist of accepted MIME strings. */
  allowedMimes: readonly string[];
}

export interface AssertRasterUploadResult {
  /** Canonical sniffed MIME (e.g. image/jpeg). */
  sniffedMime: string;
  /** Absolute path after possible rename to sniffed extension. */
  filePath: string;
  /** Final basename. */
  filename: string;
}

/**
 * Read magic bytes from a multer disk file, reject when sniff fails or is
 * outside the allowlist / mismatches the declared MIME family, and rename the
 * file so the on-disk extension matches the sniffed type.
 */
export function assertRasterUploadOnDisk(
  options: AssertRasterUploadOptions,
): AssertRasterUploadResult {
  const { declaredMime, filePath, allowedMimes } = options;
  if (!filePath || !fs.existsSync(filePath)) {
    throw new RasterUploadValidationError('Upload file missing');
  }

  const fd = fs.openSync(filePath, 'r');
  let header: Buffer;
  try {
    header = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, header, 0, 16, 0);
    header = header.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }

  const sniffed = sniffRasterMime(header);
  if (!sniffed) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    throw new RasterUploadValidationError(
      'File content is not a recognized image type',
    );
  }

  const allowedCanonical = new Set(
    allowedMimes.map((m) => canonicalRasterMime(m)),
  );
  if (!allowedCanonical.has(canonicalRasterMime(sniffed))) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    throw new RasterUploadValidationError(
      `File type ${sniffed} is not allowed`,
    );
  }

  const declaredCanonical = canonicalRasterMime(declaredMime);
  if (
    declaredCanonical &&
    allowedCanonical.has(declaredCanonical) &&
    declaredCanonical !== canonicalRasterMime(sniffed)
  ) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    throw new RasterUploadValidationError(
      'Declared content type does not match file content',
    );
  }

  const desiredExt = extensionForRasterMime(sniffed);
  if (!desiredExt) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    throw new RasterUploadValidationError(
      `File type ${sniffed} is not allowed`,
    );
  }

  const dir = path.dirname(filePath);
  const currentBase = path.basename(filePath);
  const currentExt = path.extname(currentBase).toLowerCase();
  let finalPath = filePath;
  let finalName = currentBase;

  if (currentExt !== desiredExt) {
    const stem = currentBase.slice(0, currentBase.length - currentExt.length);
    finalName = `${stem}${desiredExt}`;
    finalPath = path.join(dir, finalName);
    fs.renameSync(filePath, finalPath);
  }

  return {
    sniffedMime: sniffed,
    filePath: finalPath,
    filename: finalName,
  };
}
