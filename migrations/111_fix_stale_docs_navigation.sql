-- Migration 111: Correct stale navigation instructions in the in-app docs
--
-- Two published articles describe UI that no longer exists:
--
--   1. `firewalls` tells the reader to open the VPS detail page, go to the
--      "Networking" section, then click "Firewalls". Firewalls is now its own
--      top-level VPS tab (`src/lib/vpsTabs.ts` — id `firewall`, label
--      "Firewalls"), a sibling of Networking rather than nested inside it. It
--      is also provider-gated (`isLinodeOnly: true`), which the article never
--      mentioned.
--
--   2. `billing-overview` tells the reader to add or update their PayPal
--      account in "Billing → Payment Methods". The customer Billing page has
--      only the overview / transactions / history / volumes tabs
--      (`src/pages/Billing.tsx`); there is no Payment Methods section. PayPal
--      is chosen during the Add Funds checkout flow, which is what the
--      `payments` article already documents correctly.
--
-- Forward-only and idempotent. Article bodies are stored with CRLF line
-- endings, so each REPLACE() targets the smallest CRLF-free fragment that is
-- unique within the article — this avoids depending on newline encoding.
-- Every UPDATE is scoped by slug and guarded with an ILIKE check, so re-running
-- is a no-op and environments that never received the original text are left
-- untouched. Wording stays provider-neutral to match the convention set by
-- migrations 039/046 and the providerDisplay helper.

-- Fix 1a: firewalls — collapse the two-step Networking navigation into the
-- single Firewalls tab. Targets one line, so CRLF never appears in the needle.
UPDATE documentation_articles
SET content = REPLACE(
      content,
      '<li>Go to the <strong>Networking</strong> section</li>',
      '<li>Open the <strong>Firewalls</strong> tab</li>'
    ),
    updated_at = NOW()
WHERE slug = 'firewalls'
  AND content LIKE '%<li>Go to the <strong>Networking</strong> section</li>%';

-- Fix 1b: drop the now-redundant "Click Firewalls" step left behind by 1a.
UPDATE documentation_articles
SET content = REPLACE(
      content,
      '<li>Click <strong>Firewalls</strong></li>',
      ''
    ),
    updated_at = NOW()
WHERE slug = 'firewalls'
  AND content LIKE '%<li>Open the <strong>Firewalls</strong> tab</li>%'
  AND content LIKE '%<li>Click <strong>Firewalls</strong></li>%';

-- Fix 1c: note that the tab is provider-gated. Anchored to the closing </ol>
-- of the "Attaching a Firewall" list, which is followed by the Common Firewall
-- Rules heading.
UPDATE documentation_articles
SET content = REPLACE(
      content,
      '<h3>Common Firewall Rules</h3>',
      '<p><em>Note:</em> the <strong>Firewalls</strong> tab appears only on instances whose provider supports managed firewalls. If you do not see it, your instance does not support this feature.</p>'
      || chr(13) || chr(10) || chr(13) || chr(10) ||
      '<h3>Common Firewall Rules</h3>'
    ),
    updated_at = NOW()
WHERE slug = 'firewalls'
  AND content LIKE '%<h3>Common Firewall Rules</h3>%'
  AND content NOT LIKE '%provider supports managed firewalls%';

-- Fix 2: billing-overview — there is no Payment Methods section.
UPDATE documentation_articles
SET content = REPLACE(
      content,
      'Add or update your PayPal account in <strong>Billing → Payment Methods</strong>.',
      'You choose your PayPal account during checkout when you add funds to your wallet — open <strong>Billing</strong> and click <strong>Add Funds</strong>.'
    ),
    updated_at = NOW()
WHERE slug = 'billing-overview'
  AND content LIKE '%Billing → Payment Methods%';
