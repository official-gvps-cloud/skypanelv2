import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { themeService } from '../services/themeService.js';
import { config } from '../config/index.js';
import { contentTypeForRasterFilename } from '../lib/rasterUpload.js';

const router = express.Router();

router.get('/', async (_req, res) => {
  try {
    const theme = await themeService.getThemeConfig();
    res.json({ theme });
  } catch (err: unknown) {
    console.error('Theme config fetch error:', err);
    res.status(500).json({ error: 'Failed to load theme configuration' });
  }
});

// ─── Serve uploaded brand assets (logo / favicon) ──────────────────────
// Public and unauthenticated by design — the site logo/favicon must render
// for anonymous visitors. Mirrors the public blog image serving route
// (api/routes/blog.ts GET /images/:filename).
const BRAND_UPLOAD_DIR = path.resolve(config.UPLOAD_PATH, 'branding');

function resolveBrandAsset(filename: string): string | null {
  const normalized = path.basename(filename);
  if (!normalized || normalized !== filename) return null;
  const filePath = path.join(BRAND_UPLOAD_DIR, normalized);
  return fs.existsSync(filePath) ? filePath : null;
}

router.get('/assets/:filename', (req: Request, res: Response): void => {
  const filename = req.params.filename;
  const contentType = contentTypeForRasterFilename(filename);
  if (!contentType) {
    // Refuse non-raster extensions even if a legacy file exists on disk.
    res.status(404).json({ error: 'Asset not found' });
    return;
  }
  const filePath = resolveBrandAsset(filename);
  if (!filePath) {
    res.status(404).json({ error: 'Asset not found' });
    return;
  }
  // Explicit raster Content-Type from extension allowlist + nosniff so the
  // browser never MIME-sniffs a spoofed upload into HTML/JS execution.
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath, (err) => {
    if (err) {
      console.error('Brand asset sendFile error:', err);
      if (!res.headersSent) {
        res.status(404).json({ error: 'Asset not found' });
      }
    }
  });
});

export default router;
