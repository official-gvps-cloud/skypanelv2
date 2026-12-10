import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  assertRasterUploadOnDisk,
  canonicalRasterMime,
  extensionForRasterMime,
  RasterUploadValidationError,
  sniffRasterMime,
  BLOG_RASTER_MIMES,
  BRAND_RASTER_MIMES,
} from '../../api/lib/rasterUpload.js';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const GIF_HEADER = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00]);
const WEBP_HEADER = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const ICO_HEADER = Buffer.from([0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x10, 0x10]);

describe('sniffRasterMime', () => {
  it('detects png/jpeg/gif/webp/ico', () => {
    expect(sniffRasterMime(PNG_HEADER)).toBe('image/png');
    expect(sniffRasterMime(JPEG_HEADER)).toBe('image/jpeg');
    expect(sniffRasterMime(GIF_HEADER)).toBe('image/gif');
    expect(sniffRasterMime(WEBP_HEADER)).toBe('image/webp');
    expect(sniffRasterMime(ICO_HEADER)).toBe('image/x-icon');
  });

  it('returns null for empty or unknown payloads', () => {
    expect(sniffRasterMime(Buffer.alloc(0))).toBeNull();
    expect(sniffRasterMime(Buffer.from('<html>not an image</html>'))).toBeNull();
    expect(sniffRasterMime(Buffer.from([0x00, 0x01, 0x02, 0x03]))).toBeNull();
  });
});

describe('canonicalRasterMime / extensionForRasterMime', () => {
  it('normalizes jpg and icon aliases', () => {
    expect(canonicalRasterMime('image/jpg')).toBe('image/jpeg');
    expect(canonicalRasterMime('image/vnd.microsoft.icon')).toBe('image/x-icon');
  });

  it('maps mime to fixed extension', () => {
    expect(extensionForRasterMime('image/png')).toBe('.png');
    expect(extensionForRasterMime('image/jpeg')).toBe('.jpg');
    expect(extensionForRasterMime('image/x-icon')).toBe('.ico');
  });
});

describe('assertRasterUploadOnDisk', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'raster-upload-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  function writeTmp(name: string, buf: Buffer): string {
    const p = path.join(tmpDir, name);
    fs.writeFileSync(p, buf);
    return p;
  }

  it('accepts matching png for blog allowlist', () => {
    const filePath = writeTmp('a.png', PNG_HEADER);
    const result = assertRasterUploadOnDisk({
      declaredMime: 'image/png',
      filePath,
      allowedMimes: BLOG_RASTER_MIMES,
    });
    expect(result.sniffedMime).toBe('image/png');
    expect(result.filename).toBe('a.png');
    expect(fs.existsSync(result.filePath)).toBe(true);
  });

  it('renames extension to match sniffed type when declared matches', () => {
    // Multer named it .jpg from a wrong declared path; content + declared are PNG.
    const filePath = writeTmp('uuid.jpg', PNG_HEADER);
    const result = assertRasterUploadOnDisk({
      declaredMime: 'image/png',
      filePath,
      allowedMimes: BLOG_RASTER_MIMES,
    });
    expect(result.filename).toBe('uuid.png');
    expect(fs.existsSync(result.filePath)).toBe(true);
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('rejects declared/sniffed family mismatch', () => {
    const filePath = writeTmp('uuid.jpg', PNG_HEADER);
    expect(() =>
      assertRasterUploadOnDisk({
        declaredMime: 'image/jpeg',
        filePath,
        allowedMimes: BLOG_RASTER_MIMES,
      }),
    ).toThrow(RasterUploadValidationError);
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('rejects non-image polyglot', () => {
    const filePath = writeTmp('evil.png', Buffer.from('<script>alert(1)</script>'));
    expect(() =>
      assertRasterUploadOnDisk({
        declaredMime: 'image/png',
        filePath,
        allowedMimes: BLOG_RASTER_MIMES,
      }),
    ).toThrow(/recognized image/i);
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('rejects gif when only brand allowlist (no gif)', () => {
    const filePath = writeTmp('x.gif', GIF_HEADER);
    expect(() =>
      assertRasterUploadOnDisk({
        declaredMime: 'image/gif',
        filePath,
        allowedMimes: BRAND_RASTER_MIMES,
      }),
    ).toThrow(RasterUploadValidationError);
  });

  it('accepts ico for brand allowlist', () => {
    const filePath = writeTmp('f.ico', ICO_HEADER);
    const result = assertRasterUploadOnDisk({
      declaredMime: 'image/x-icon',
      filePath,
      allowedMimes: BRAND_RASTER_MIMES,
    });
    expect(result.sniffedMime).toBe('image/x-icon');
  });
});
