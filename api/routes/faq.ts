/**
 * Public FAQ Routes
 * Handle public-facing FAQ content retrieval
 */
import { Router, type Request, type Response } from 'express';
import { query } from '../lib/database.js';
import { fetchGitHubCommits } from '../services/githubService.js';
import {
  buildChangelogEntries,
  getChangelogEntriesFromDb,
} from '../services/changelogService.js';
import { sendSafeErrorResponse } from '../lib/errorHandling.js';
import { LinodeToggleService } from '../services/linodeToggle.js';
import { PlatformToggleService } from '../services/platformToggle.js';
import { EnhanceToggleService } from '../services/enhanceToggle.js';
import { articleProductSqlFilter } from '../services/productContentVisibility.js';

const router = Router();

/**
 * Get all active FAQ categories with their items
 * GET /api/faq/categories
 */
router.get('/categories', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [categoriesResult, vpsEnabled, platformEnabled, hostingEnabled] =
      await Promise.all([
        query(
          `SELECT id, name, description, display_order, product
           FROM faq_categories
           WHERE is_active = true
           ORDER BY display_order ASC, created_at ASC`
        ),
        LinodeToggleService.isEffectivelyEnabled(),
        PlatformToggleService.isEffectivelyEnabled(),
        EnhanceToggleService.isEffectivelyEnabled(),
      ]);

    const productEnabled: Record<string, boolean> = {
      vps: vpsEnabled,
      app_platform: platformEnabled,
      hosting: hostingEnabled,
    };

    const categories = (categoriesResult.rows || []).filter((category) => {
      if (!category.product) return true;
      return productEnabled[category.product] === true;
    });

    // Fetch all active items for these categories. Product-tagged items
    // (faq_items.product, migration 195) are hidden when their product is off,
    // even inside product-agnostic categories.
    const categoryIds = categories.map(c => c.id);
    const itemProductFilter = articleProductSqlFilter('product', {
      vps: vpsEnabled,
      hosting: hostingEnabled,
      appPlatform: platformEnabled,
    });

    let items: any[] = [];
    if (categoryIds.length > 0) {
      const itemsResult = await query(
        `SELECT id, category_id, question, answer, display_order
         FROM faq_items
         WHERE category_id = ANY($1) AND is_active = true AND ${itemProductFilter}
         ORDER BY display_order, created_at ASC`,
        [categoryIds]
      );
      items = itemsResult.rows || [];
    }

    // Group items by category
    const categoriesWithItems = categories.map(category => ({
      id: category.id,
      name: category.name,
      description: category.description,
      display_order: category.display_order,
      product: category.product ?? null,
      items: items
        .filter(item => item.category_id === category.id)
        .map(item => ({
          id: item.id,
          question: item.question,
          answer: item.answer,
          display_order: item.display_order
        }))
    }));

    res.json({ categories: categoriesWithItems });
  } catch (error: any) {
    console.error('FAQ categories fetch error:', error);
    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: 'Failed to fetch FAQ categories',
    });
  }
});

/**
 * Get all active latest updates (from GitHub commits)
 * GET /api/faq/updates
 *
 * Returns the latest 5 commits as FAQ "updates". The repo is private, so we do
 * NOT surface GitHub commit URLs (they 404 for visitors) — instead each entry
 * carries an auto-generated plain-English summary in `description`.
 */
router.get('/updates', async (_req: Request, res: Response): Promise<void> => {
  try {
    // Fast path: read pre-computed entries from the DB (no GitHub/LLM calls).
    let entries = await getChangelogEntriesFromDb(5);

    // Fallback: live fetch if the table is empty (first boot / side effects off).
    if (entries.length === 0) {
      const commits = await fetchGitHubCommits(5, true); // forceRefresh
      entries = await buildChangelogEntries(commits, { useAi: true });
    }

    // Transform enriched entries to match the FAQUpdate shape (no `url`)
    const updates = entries.map(entry => ({
      id: entry.sha,
      title: entry.subject,
      description: entry.summary,
      published_date: entry.date,
      display_order: 0,
      author: entry.author.username,
    }));

    res.json({ updates });
  } catch (error: any) {
    console.error('FAQ updates fetch error:', error);
    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: 'Failed to fetch FAQ updates',
    });
  }
});

export default router;
