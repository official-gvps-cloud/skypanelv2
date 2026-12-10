-- Migration 196: Scrub VPS mentions from hosting FAQ answers that stay
-- visible when only hosting is enabled. REPLACE() is a no-op when absent.

UPDATE faq_items SET answer = REPLACE(answer,
  'from the same dashboard as VPS, billing, support, and organization resources',
  'from the same dashboard as billing, support, and organization resources'),
  updated_at = NOW()
WHERE question = 'What web hosting does the platform offer?';

UPDATE faq_items SET answer = REPLACE(answer,
  'the same wallet used for VPS and other services',
  'the same wallet used for all services'),
  updated_at = NOW()
WHERE question = 'How is web hosting billed?';
