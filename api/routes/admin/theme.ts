import express, { type Response } from "express";
import { body, validationResult } from "express-validator";
import path from "path";
import fs from "fs";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { authenticateToken } from "../../middleware/auth.js";
import { requireAdmin } from "../../middleware/auth.js";
import { config } from "../../config/index.js";
import { logActivity } from "../../services/activityLogger.js";
import {
  themeService,
  type StoredThemePreset,
} from "../../services/themeService.js";
import { clearEmailPaletteCache } from "../../services/emailTemplateService.js";
import {
  BRAND_RASTER_MIMES,
  assertRasterUploadOnDisk,
  extensionForRasterMime,
  RasterUploadValidationError,
} from "../../lib/rasterUpload.js";

/** Validate magic bytes after multer; mutate req.file to sniffed name/MIME. */
function validateBrandUpload(req: { file?: Express.Multer.File }, res: Response): boolean {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return false;
  }
  try {
    const validated = assertRasterUploadOnDisk({
      declaredMime: req.file.mimetype,
      filePath: req.file.path,
      allowedMimes: BRAND_RASTER_MIMES,
    });
    req.file.path = validated.filePath;
    req.file.filename = validated.filename;
    req.file.mimetype = validated.sniffedMime;
    return true;
  } catch (err) {
    if (err instanceof RasterUploadValidationError) {
      res.status(400).json({ error: err.message });
      return false;
    }
    throw err;
  }
}

const router = express.Router();

// ─── Brand asset uploads (logo / favicon) ──────────────────────────────
// Same disk-storage + file-type-restriction pattern as the blog cover-image
// upload (api/routes/admin/blog.ts) — reused rather than reinvented. Files
// are served back out publicly via GET /api/theme/assets/:filename
// (api/routes/theme.ts) since branding must render for anonymous visitors.
const BRAND_UPLOAD_DIR = path.resolve(config.UPLOAD_PATH, "branding");

if (!fs.existsSync(BRAND_UPLOAD_DIR)) {
  fs.mkdirSync(BRAND_UPLOAD_DIR, { recursive: true });
}

function resolveBrandFilePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const normalized = path.basename(String(url));
  if (!normalized || normalized === "." || normalized === "..") return null;
  return path.join(BRAND_UPLOAD_DIR, normalized);
}

const brandImageFilter = (
  _req: any,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
) => {
  // SVG deliberately excluded: it's rendered inline on the app origin for
  // anonymous visitors (see api/routes/theme.ts), and an SVG can carry
  // <script>/event-handler payloads -- allowing it here is a stored-XSS
  // vector reachable via any compromised admin account. PNG/ICO/WebP cover
  // every real logo/favicon need without that risk.
  // Extension is derived from MIME only (ignore originalname) so spoofed
  // filenames cannot land as .html/.svg on the public asset route.
  if (extensionForRasterMime(file.mimetype) && (BRAND_RASTER_MIMES as readonly string[]).includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`File type ${file.mimetype} is not allowed`));
  }
};

const brandUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, BRAND_UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = extensionForRasterMime(file.mimetype);
      if (!ext) {
        cb(new Error(`File type ${file.mimetype} is not allowed`), "");
        return;
      }
      cb(null, `${uuidv4()}${ext}`);
    },
  }),
  fileFilter: brandImageFilter,
  limits: { fileSize: config.MAX_FILE_SIZE },
});

const allowedThemePresetIds = new Set([
  "teal",
  "mono",
  "red",
  "violet",
  "emerald",
  "amber",
  "rose",
  "blue",
  "slate",
  "orange",
  "zinc",
  "stone",
  "aurora",
  "midnight",
  "sage",
  "cyan",
  "purple",
  "pink",
  "yellow",
  "brown",
  "hacker",
  "motionfit",
  "custom",
]);

router.get("/theme", authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const theme = await themeService.getThemeConfig();
    res.json({ theme });
  } catch (err: unknown) {
    console.error("Admin theme fetch error:", err);
    res.status(500).json({ error: "Failed to load theme configuration" });
  }
});

router.put(
  "/theme",
  authenticateToken,
  requireAdmin,
  [
    body("presetId").isString().trim().notEmpty(),
    body("customPreset").optional().isObject(),
  ],
  async (req: any, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { presetId: presetIdRaw, customPreset } = req.body as {
        presetId: string;
        customPreset?: unknown;
      };
      const presetId = presetIdRaw.trim();

      if (!allowedThemePresetIds.has(presetId)) {
        res.status(400).json({ error: "Invalid theme preset id" });
        return;
      }

      const theme = await themeService.updateThemeConfig({
        presetId,
        // Omit the key entirely when not provided so updateThemeConfig's merge
        // keeps whatever custom-preset colors are already active.
        ...(customPreset !== undefined
          ? { customPreset: customPreset as StoredThemePreset | null }
          : {}),
        updatedBy: req.user?.id ?? null,
      });

      clearEmailPaletteCache();

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "theme_update",
            entityType: "theme",
            entityId: theme.presetId,
            message: `Theme updated to ${theme.presetId}`,
            status: "success",
            metadata: {
              presetId: theme.presetId,
              hasCustomPreset: Boolean(theme.customPreset),
            },
          },
          req,
        );
      }

      res.json({ theme });
    } catch (err: unknown) {
      console.error("Admin theme update error:", err);
      res.status(500).json({ error: "Failed to update theme" });
    }
  },
);

// ─── Interface style (component skin switch) ────────────────────────────
// Single-field route mirroring /theme/branding below: toggles the global
// neobrutalism CSS skin (src/styles/neobrutalism.css) on/off for all users.
// Colors are untouched, so the email palette cache is NOT cleared here.

router.put(
  "/theme/style",
  authenticateToken,
  requireAdmin,
  [body("uiStyle").isIn(["default", "neobrutalism"])],
  async (req: any, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const uiStyle = req.body?.uiStyle === "neobrutalism" ? "neobrutalism" : "default";

      const theme = await themeService.updateThemeConfig({
        uiStyle,
        updatedBy: req.user?.id ?? null,
      });

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "theme_style_update",
            entityType: "theme",
            entityId: uiStyle,
            message: `Interface style set to ${uiStyle}`,
            status: "success",
            metadata: { uiStyle },
          },
          req,
        );
      }

      res.json({ theme });
    } catch (err: unknown) {
      console.error("Admin theme style update error:", err);
      res.status(500).json({ error: "Failed to update interface style" });
    }
  },
);

// ─── Brand identity: site name ──────────────────────────────────────────

router.put(
  "/theme/branding",
  authenticateToken,
  requireAdmin,
  [body("siteName").optional({ values: "falsy" }).isString().trim().isLength({ max: 120 })],
  async (req: any, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const siteNameRaw = req.body?.siteName;
      const siteName = typeof siteNameRaw === "string" && siteNameRaw.trim().length > 0
        ? siteNameRaw.trim()
        : null;

      const theme = await themeService.updateThemeConfig({
        siteName,
        updatedBy: req.user?.id ?? null,
      });

      clearEmailPaletteCache();

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "theme_branding_update",
            entityType: "theme",
            entityId: "branding",
            message: siteName ? `Site name set to "${siteName}"` : "Site name cleared",
            status: "success",
            metadata: { siteName },
          },
          req,
        );
      }

      res.json({ theme });
    } catch (err: unknown) {
      console.error("Admin theme branding update error:", err);
      res.status(500).json({ error: "Failed to update site name" });
    }
  },
);

// ─── Brand identity: logo ───────────────────────────────────────────────

router.post(
  "/theme/logo",
  authenticateToken,
  requireAdmin,
  brandUpload.single("file"),
  async (req: any, res: Response) => {
    try {
      if (!validateBrandUpload(req, res)) return;

      const current = await themeService.getThemeConfig();
      const oldFilePath = resolveBrandFilePath(current.logoUrl);

      const logoUrl = `/api/theme/assets/${req.file.filename}`;
      const theme = await themeService.updateThemeConfig({
        logoUrl,
        updatedBy: req.user?.id ?? null,
      });

      if (oldFilePath && fs.existsSync(oldFilePath)) {
        fs.unlink(oldFilePath, () => {});
      }

      clearEmailPaletteCache();

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "theme_logo_update",
            entityType: "theme",
            entityId: "logo",
            message: "Site logo updated",
            status: "success",
            metadata: { logoUrl },
          },
          req,
        );
      }

      res.json({ theme });
    } catch (err: unknown) {
      console.error("Admin theme logo upload error:", err);
      res.status(500).json({ error: "Failed to upload logo" });
    }
  },
);

router.delete(
  "/theme/logo",
  authenticateToken,
  requireAdmin,
  async (req: any, res: Response) => {
    try {
      const current = await themeService.getThemeConfig();
      const filePath = resolveBrandFilePath(current.logoUrl);

      const theme = await themeService.updateThemeConfig({
        logoUrl: null,
        updatedBy: req.user?.id ?? null,
      });

      if (filePath && fs.existsSync(filePath)) {
        fs.unlink(filePath, () => {});
      }

      clearEmailPaletteCache();

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "theme_logo_update",
            entityType: "theme",
            entityId: "logo",
            message: "Site logo removed",
            status: "success",
            metadata: { logoUrl: null },
          },
          req,
        );
      }

      res.json({ theme });
    } catch (err: unknown) {
      console.error("Admin theme logo delete error:", err);
      res.status(500).json({ error: "Failed to remove logo" });
    }
  },
);

// ─── Brand identity: favicon ─────────────────────────────────────────────

router.post(
  "/theme/favicon",
  authenticateToken,
  requireAdmin,
  brandUpload.single("file"),
  async (req: any, res: Response) => {
    try {
      if (!validateBrandUpload(req, res)) return;

      const current = await themeService.getThemeConfig();
      const oldFilePath = resolveBrandFilePath(current.faviconUrl);

      const faviconUrl = `/api/theme/assets/${req.file.filename}`;
      const theme = await themeService.updateThemeConfig({
        faviconUrl,
        updatedBy: req.user?.id ?? null,
      });

      if (oldFilePath && fs.existsSync(oldFilePath)) {
        fs.unlink(oldFilePath, () => {});
      }

      clearEmailPaletteCache();

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "theme_favicon_update",
            entityType: "theme",
            entityId: "favicon",
            message: "Site favicon updated",
            status: "success",
            metadata: { faviconUrl },
          },
          req,
        );
      }

      res.json({ theme });
    } catch (err: unknown) {
      console.error("Admin theme favicon upload error:", err);
      res.status(500).json({ error: "Failed to upload favicon" });
    }
  },
);

router.delete(
  "/theme/favicon",
  authenticateToken,
  requireAdmin,
  async (req: any, res: Response) => {
    try {
      const current = await themeService.getThemeConfig();
      const filePath = resolveBrandFilePath(current.faviconUrl);

      const theme = await themeService.updateThemeConfig({
        faviconUrl: null,
        updatedBy: req.user?.id ?? null,
      });

      if (filePath && fs.existsSync(filePath)) {
        fs.unlink(filePath, () => {});
      }

      clearEmailPaletteCache();

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "theme_favicon_update",
            entityType: "theme",
            entityId: "favicon",
            message: "Site favicon removed",
            status: "success",
            metadata: { faviconUrl: null },
          },
          req,
        );
      }

      res.json({ theme });
    } catch (err: unknown) {
      console.error("Admin theme favicon delete error:", err);
      res.status(500).json({ error: "Failed to remove favicon" });
    }
  },
);

// ─── Saved custom presets (multi-slot) ──────────────────────────────────
// Independent of the single "currently active" customPreset slot used by the
// base preset picker (PUT /theme above) — this is a named library of presets
// an admin can create/select/delete from. Selecting one is just PUT /theme
// with presetId: "custom" + that preset's light/dark, reusing the existing
// apply path rather than adding a second one.

router.post(
  "/theme/presets",
  authenticateToken,
  requireAdmin,
  [
    body("name").isString().trim().isLength({ min: 1, max: 60 }),
    body("light").isObject(),
    body("dark").isObject(),
  ],
  async (req: any, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { name, light, dark } = req.body as {
        name: string;
        light: Record<string, unknown>;
        dark: Record<string, unknown>;
      };

      const current = await themeService.getThemeConfig();
      const newPreset: StoredThemePreset = {
        id: uuidv4(),
        label: name.trim(),
        light: light as Record<string, string>,
        dark: dark as Record<string, string>,
      };

      const theme = await themeService.updateThemeConfig({
        customPresets: [...(current.customPresets ?? []), newPreset],
        updatedBy: req.user?.id ?? null,
      });

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "theme_preset_create",
            entityType: "theme_preset",
            entityId: newPreset.id,
            message: `Saved custom theme preset "${newPreset.label}"`,
            status: "success",
            metadata: { presetId: newPreset.id, label: newPreset.label },
          },
          req,
        );
      }

      res.status(201).json({ theme });
    } catch (err: unknown) {
      console.error("Admin theme preset create error:", err);
      res.status(500).json({ error: "Failed to save theme preset" });
    }
  },
);

router.delete(
  "/theme/presets/:id",
  authenticateToken,
  requireAdmin,
  async (req: any, res: Response) => {
    try {
      const { id } = req.params;
      const current = await themeService.getThemeConfig();
      const existing = (current.customPresets ?? []).find((p) => p.id === id);
      if (!existing) {
        res.status(404).json({ error: "Theme preset not found" });
        return;
      }

      const theme = await themeService.updateThemeConfig({
        customPresets: (current.customPresets ?? []).filter((p) => p.id !== id),
        updatedBy: req.user?.id ?? null,
      });

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "theme_preset_delete",
            entityType: "theme_preset",
            entityId: id,
            message: `Deleted custom theme preset "${existing.label}"`,
            status: "success",
            metadata: { presetId: id, label: existing.label },
          },
          req,
        );
      }

      res.json({ theme });
    } catch (err: unknown) {
      console.error("Admin theme preset delete error:", err);
      res.status(500).json({ error: "Failed to delete theme preset" });
    }
  },
);

export default router;
