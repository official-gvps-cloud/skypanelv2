-- Migration 081: Correct volume auto-mount wording in the Volumes docs
--
-- The block storage provider automatically formats and mounts a freshly
-- created volume on supported operating systems, but not on every image, and
-- not when reattaching a previously detached volume. Migration 080 stated the
-- opposite ("is not yet visible ... you must format and mount it"), so this
-- patches the affected article bodies with surgical REPLACE() UPDATEs.
--
-- Forward-only: 080 is already applied and must not be edited. Each UPDATE is
-- scoped to the `volumes` category and guarded with an ILIKE check so it is
-- idempotent (a no-op on re-run, and safe on environments where 080 has not
-- shipped yet). All wording stays provider-neutral to match the repo
-- convention enforced by migrations 046/039 and the providerDisplay helper.

-- Fix 1: creating-volumes — "After creation" paragraph.
UPDATE documentation_articles
SET content = REPLACE(
      content,
      'The volume is attached at the block level but is not yet visible inside the operating system. To make the storage usable you must format and mount it. Follow the steps in ',
      'On supported operating systems the block storage provider automatically formats and mounts a newly created volume, so it is often ready to use inside the instance with no extra steps. This automatic mounting is not available on every image, and it does not run when you reattach a previously detached volume. If the storage does not appear automatically, format and mount it yourself. See '
    ),
    updated_at = NOW()
WHERE slug = 'creating-volumes'
  AND category_id = (SELECT id FROM documentation_categories WHERE slug = 'volumes')
  AND content ILIKE '%is not yet visible inside the operating system%';

-- Fix 2: mounting-volumes — intro paragraph.
UPDATE documentation_articles
SET content = REPLACE(
      content,
      'A newly created volume (or a newly attached detached volume) is connected at the block level but is not yet usable inside the operating system. You need to format it, mount it, and add it to your filesystem table so it survives a reboot.',
      'A volume must be formatted and mounted before you can use it inside the operating system. On supported operating systems the block storage provider does this automatically for a newly created volume, but you will need to do it yourself if your image does not support automatic mounting, or when you reattach a previously detached volume. The steps below cover formatting, mounting, persisting the mount across reboots, growing the filesystem after a resize, and unmounting before detach.'
    ),
    updated_at = NOW()
WHERE slug = 'mounting-volumes'
  AND category_id = (SELECT id FROM documentation_categories WHERE slug = 'volumes')
  AND content ILIKE '%is connected at the block level but is not yet usable%';

-- Fix 3: understanding-volumes — resize-only filesystem-grow callout. A freshly
-- created, auto-mounted volume already has a correctly sized filesystem; only a
-- resized volume needs growing.
UPDATE documentation_articles
SET content = REPLACE(
      content,
      'A newly created or resized volume shows more capacity at the block level, but the filesystem inside still needs to be grown.',
      'After you resize a volume to a larger size, the extra space is available at the block level but the filesystem still needs to be grown to use it.'
    ),
    updated_at = NOW()
WHERE slug = 'understanding-volumes'
  AND category_id = (SELECT id FROM documentation_categories WHERE slug = 'volumes')
  AND content ILIKE '%A newly created or resized volume shows more capacity%';
