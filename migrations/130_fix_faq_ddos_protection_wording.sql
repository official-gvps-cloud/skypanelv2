-- Migration 130: Correct DDoS FAQ wording
-- Description:
--   FAQ previously claimed "basic" protection with "Advanced DDoS mitigation"
--   as a paid add-on. That product does not exist. DDoS protection is included
--   with every service and runs on our infrastructure backend.
-- Idempotent: only updates rows that still contain the incorrect wording.

UPDATE faq_items
SET answer = 'Yes. DDoS protection is included with every service at no extra cost. Mitigation runs on our infrastructure backend to help keep your servers online during attack traffic.',
    updated_at = NOW()
WHERE question = 'Do you provide DDoS protection?'
  AND (
    answer ILIKE '%Advanced DDoS mitigation is available as an add-on%'
    OR answer ILIKE '%basic DDoS protection%'
  );
