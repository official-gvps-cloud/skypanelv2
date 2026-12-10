/**
 * Keyword search over public documentation + FAQ for the support chat agent.
 * No embeddings / vector store — ranks by simple token overlap + ILIKE.
 */
import { query } from '../lib/database.js';
import { resolveClientBaseUrl } from '../lib/clientBaseUrl.js';
import {
  ALL_PRODUCTS_VISIBLE,
  articleProductSqlFilter,
  enabledFaqProducts,
  hiddenDocsCategorySlugs,
  type ProductVisibility,
} from './productContentVisibility.js';

export interface KnowledgeSource {
  type: 'docs' | 'faq' | 'pricing';
  title: string;
  url: string;
  snippet: string;
}

/**
 * Identify questions that should render pricing cards + the detailed feature block.
 * Plan-name grounding no longer depends on this — the roster is always injected.
 * Bare product words alone must still not match operational/how-to questions.
 */
/** True when the user is asking about reserved / static / dedicated public IPv4. */
export function isReservedIpQuestion(question: string): boolean {
  return /\b((reserved|static|dedicated)\s+ip(s|v4)?|reserved\s+ipv4)\b/i.test(
    question || '',
  );
}

export function isPricingQuestion(question: string): boolean {
  const q = (question || '').trim();
  if (!q) return false;
  return (
    isReservedIpQuestion(q) ||
    /\b(price|pricing|prices|cost|costs|cheap(?:est)?|expensive|affordable|budget|how\s+much|per\s*hour|per\s*month|hourly\s+rate|monthly\s+rate|plan\s+cost|pricing\s+page)\b/i.test(
      q,
    ) ||
    /\b(compare|comparison)\b.{0,40}\b(plan|plans|pricing|price|cost|vps|hosting|platform|app\s*platform|docker)\b/i.test(q) ||
    /\b(plan|plans|vps|hosting|platform|app\s*platform|app\s*server|docker)\b.{0,40}\b(compare|comparison|price|pricing|cost|costs)\b/i.test(q) ||
    /\b((?:any|some)\s+)?(better|other|bigger|smaller|upgraded?|cheaper)\s+plans?\b/i.test(q) ||
    /\bwhat\s+else\s+(do\s+you\s+have|is\s+there|are\s+there)\b/i.test(q) ||
    /\banything\s+(bigger|smaller|better|else|cheaper)\b/i.test(q)
  );
}

/** True when the user is asking for the lowest/cheapest option. */
export function isCheapIntentQuestion(question: string): boolean {
  return /\b(cheap(?:est)?|lowest|least\s+expensive|budget|most\s+affordable)\b/i.test(
    question || '',
  );
}

/**
 * Join CLIENT_URL + portal path for LLM citations.
 * KnowledgeSource.url stays relative for SPA source chips.
 */
export function absolutePortalUrl(path: string, baseUrl?: string): string {
  const base = (baseUrl ?? resolveClientBaseUrl()).trim().replace(/\/+$/, '');
  const p = path.startsWith('/') ? path : '/' + path;
  if (!base) return p;
  return base + p;
}

const MAX_SOURCES = 5;
const SNIPPET_CHARS = 900;

/** Strip HTML tags and collapse whitespace for LLM context. */
export function stripHtml(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extract searchable tokens (length >= 3), lowercased, deduped. */
export function extractSearchTokens(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
  return [...new Set(tokens)].slice(0, 12);
}

function truncateSnippet(text: string, max = SNIPPET_CHARS): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function scoreText(haystack: string, tokens: string[]): number {
  const lower = haystack.toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (lower.includes(token)) {
      score += 1;
      // Title/early matches get a slight bump when the token appears near the start
      const idx = lower.indexOf(token);
      if (idx >= 0 && idx < 80) score += 0.5;
    }
  }
  return score;
}

/**
 * Rank official docs + FAQ against the latest user question.
 * Returns up to {@link MAX_SOURCES} snippets with canonical portal URLs.
 * Docs categories / FAQ categories belonging to disabled products are
 * excluded so the assistant never cites content the customer cannot use.
 */
export async function searchSupportKnowledge(
  userQuestion: string,
  visibility: ProductVisibility = ALL_PRODUCTS_VISIBLE,
): Promise<KnowledgeSource[]> {
  const tokens = extractSearchTokens(userQuestion);
  if (tokens.length === 0) {
    return [];
  }

  // Soft ILIKE filter: any token matches title/summary/content (or FAQ Q/A)
  const likePatterns = tokens.map((t) => `%${t.replace(/[%_]/g, '')}%`);

  const hiddenCategories = hiddenDocsCategorySlugs(visibility);
  const docsParams: unknown[] = [...likePatterns];
  let docsCategoryFilter = '';
  if (hiddenCategories.length > 0) {
    docsCategoryFilter = ` AND c.slug != ALL($${likePatterns.length + 1}::text[])`;
    docsParams.push(hiddenCategories);
  }
  // Article-level tags (migration 193) hide product-specific articles that
  // live in shared categories.
  const docsProductFilter = ` AND ${articleProductSqlFilter('a.product', visibility)}`;

  const docsResult = await query(
    `SELECT a.title, a.slug, a.summary, a.content, c.slug AS category_slug
       FROM documentation_articles a
       JOIN documentation_categories c ON c.id = a.category_id
      WHERE a.is_active = true
        AND c.is_active = true${docsCategoryFilter}${docsProductFilter}
        AND (
          ${likePatterns
            .map(
              (_, i) =>
                `(a.title ILIKE $${i + 1} OR COALESCE(a.summary, '') ILIKE $${i + 1} OR a.content ILIKE $${i + 1})`,
            )
            .join(' OR ')}
        )
      ORDER BY a.updated_at DESC NULLS LAST
      LIMIT 40`,
    docsParams,
  );

  const allProductsEnabled =
    visibility.vps && visibility.hosting && visibility.appPlatform;
  const faqParams: unknown[] = [...likePatterns];
  let faqProductFilter = '';
  if (!allProductsEnabled) {
    const faqProducts = enabledFaqProducts(visibility);
    // Category-level product (migration 177) AND item-level product
    // (migration 195) — items use the same array, plus 'compute' items.
    const itemProductFilter = articleProductSqlFilter('i.product', visibility);
    faqProductFilter =
      ` AND (c.product IS NULL OR c.product = ANY($${likePatterns.length + 1}::text[]))` +
      ` AND ${itemProductFilter}`;
    faqParams.push(faqProducts);
  }

  const faqResult = await query(
    `SELECT i.question, i.answer
       FROM faq_items i
       JOIN faq_categories c ON c.id = i.category_id
      WHERE i.is_active = true
        AND c.is_active = true${faqProductFilter}
        AND (
          ${likePatterns
            .map(
              (_, i) =>
                `(i.question ILIKE $${i + 1} OR i.answer ILIKE $${i + 1})`,
            )
            .join(' OR ')}
        )
      ORDER BY i.display_order ASC
      LIMIT 30`,
    faqParams,
  );

  const scored: Array<KnowledgeSource & { score: number }> = [];

  for (const row of docsResult.rows || []) {
    const title = String(row.title || '');
    const summary = stripHtml(row.summary);
    const content = stripHtml(row.content);
    const blob = `${title} ${summary} ${content}`;
    const score = scoreText(blob, tokens);
    if (score <= 0) continue;
    const categorySlug = String(row.category_slug || '');
    const articleSlug = String(row.slug || '');
    scored.push({
      type: 'docs',
      title,
      url: `/docs/${encodeURIComponent(categorySlug)}/${encodeURIComponent(articleSlug)}`,
      snippet: truncateSnippet(summary || content),
      score: score + (scoreText(title, tokens) > 0 ? 1 : 0),
    });
  }

  for (const row of faqResult.rows || []) {
    const question = stripHtml(row.question);
    const answer = stripHtml(row.answer);
    const score = scoreText(`${question} ${answer}`, tokens);
    if (score <= 0) continue;
    scored.push({
      type: 'faq',
      title: question,
      url: '/faq',
      snippet: truncateSnippet(answer),
      score: score + (scoreText(question, tokens) > 0 ? 1 : 0),
    });
  }

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, MAX_SOURCES).map(({ type, title, url, snippet }) => ({
    type,
    title,
    url,
    snippet,
  }));
}

/**
 * Format sources for the LLM.
 * Emits a relative Path: (for in-chat markdown links) and absolute Link: (CLIENT_URL + path).
 */
export function formatKnowledgeForPrompt(
  sources: KnowledgeSource[],
  baseUrl?: string,
): string {
  const origin = (baseUrl ?? resolveClientBaseUrl()).trim().replace(/\/+$/, '');
  if (sources.length === 0) {
    return 'No matching official documentation or FAQ entries were found for this question.';
  }
  return sources
    .map((s, i) => {
      const path = s.url.startsWith('/') ? s.url : '/' + s.url.replace(/^\/+/, '');
      const link = absolutePortalUrl(s.url, origin);
      return (
        '[' +
        (i + 1) +
        '] (' +
        s.type +
        ') ' +
        s.title +
        '\nPath: ' +
        path +
        '\nLink: ' +
        link +
        '\nExcerpt: ' +
        s.snippet
      );
    })
    .join('\n\n');
}
