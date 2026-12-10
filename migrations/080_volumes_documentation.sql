-- Migration 080: Add Volumes documentation category and articles
--
-- Block storage volumes shipped in commits 7a70bce / e79a7ee (create/attach/
-- resize/detach/delete, hourly billing, creation-time charge, admin pricing
-- config). This adds the matching client-facing /docs content.
--
-- Copy is provider-neutral ("the block storage provider" / "your instance")
-- to match the repo convention enforced by migrations 046/039 and the
-- providerDisplay helper. The {{COMPANY_NAME}} token is resolved client-side
-- by renderDocHtml() (src/pages/docs/lib/docsContent.ts) from the live
-- BRAND_NAME constant, the same source the rest of the app uses.

INSERT INTO documentation_categories (name, description, slug, icon, display_order, is_active)
VALUES (
  'Volumes',
  'Block storage volumes: creating, attaching, resizing, mounting, encryption, and billing',
  'volumes',
  'HardDrive',
  6,
  TRUE
)
ON CONFLICT (slug) DO NOTHING;

-- Article 0: Understanding Volumes
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Understanding Volumes', 'understanding-volumes',
'<h2>Understanding Volumes</h2>
<p>A volume is an independent block storage disk that you can attach to a VPS to add storage that lives separately from the server itself. Use volumes for databases, media libraries, backups, or any data you want to grow independently of your instance''s plan.</p>

<h3>How volumes relate to a VPS</h3>
<p>A volume is its own resource. It has its own size, billing, and lifecycle, and is not tied to a specific server for its whole life. You create a volume attached to an instance, but you can later detach it and reattach it to another instance in the same region without losing the data on it.</p>
<ul>
  <li><strong>Attached</strong> — the volume is connected to a VPS and ready to use after you mount it inside the operating system.</li>
  <li><strong>Detached</strong> — the volume is disconnected from any instance. The data is preserved and the volume becomes portable. You can reattach it to another instance in the same region.</li>
</ul>

<h3>Key behaviors</h3>
<ul>
  <li><strong>Region-scoped attach</strong> — a volume can only be attached to instances in the same region it was created in. {{COMPANY_NAME}} filters the attach picker to eligible instances for you.</li>
  <li><strong>Grow-only</strong> — you can increase a volume''s size, but you cannot shrink it.</li>
  <li><strong>Bills from creation</strong> — a volume is billed from the moment it is created until it is deleted, regardless of whether it is attached or detached. Detaching a volume does not pause billing.</li>
  <li><strong>Independent of VPS power</strong> — stopping or restarting the attached instance has no effect on a volume or its billing.</li>
</ul>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Note:</strong> A newly created or resized volume shows more capacity at the block level, but the filesystem inside still needs to be grown. See <a href="/docs/volumes/mounting-volumes">Mounting &amp; Formatting Volumes</a>.
</div>

<h3>Volume statuses</h3>
<table>
<thead><tr><th>Status</th><th>Meaning</th></tr></thead>
<tbody>
<tr><td>Creating</td><td>The volume is being provisioned by the block storage provider.</td></tr>
<tr><td>Active</td><td>The volume is ready. It may be attached to an instance or detached and portable.</td></tr>
<tr><td>Resizing</td><td>A size increase is in progress.</td></tr>
<tr><td>Detaching</td><td>The volume is being disconnected from its instance.</td></tr>
<tr><td>Deleting</td><td>The volume is being permanently removed.</td></tr>
<tr><td>Deleted</td><td>The volume has been destroyed and billing has stopped.</td></tr>
<tr><td>Failed</td><td>The provider reported a problem. Open a support ticket if this persists.</td></tr>
</tbody>
</table>',
'What a block storage volume is, how it relates to a VPS, attached vs detached, and key behaviors.', 0, TRUE
FROM documentation_categories
WHERE slug = 'volumes'
ON CONFLICT DO NOTHING;

-- Article 1: Creating & Attaching a Volume
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Creating & Attaching a Volume', 'creating-volumes',
'<h2>Creating &amp; Attaching a Volume</h2>
<p>You can create a new volume from the Volumes page or from the Volumes tab of a specific VPS. A new volume is created already attached to the instance you choose.</p>

<h3>Before you begin</h3>
<ul>
  <li><strong>Wallet balance</strong> — the first hour of a volume is charged upfront at creation. {{COMPANY_NAME}} checks your balance first, and creation is rejected if you do not have enough credit.</li>
  <li><strong>Per-instance limit</strong> — each instance supports a maximum number of attached volumes. The create dialog will tell you if the selected instance is at its limit.</li>
  <li><strong>Size limits</strong> — the minimum is typically 10 GB and the maximum is typically 10,240 GB (10 TB). The exact values are set by {{COMPANY_NAME}} and shown in the create dialog.</li>
</ul>

<h3>Creating a volume</h3>
<ol>
  <li>Open <strong>Volumes</strong> in the dashboard, or the <strong>Volumes</strong> tab on a VPS.</li>
  <li>Click <strong>Create Volume</strong>.</li>
  <li>Choose the instance the volume should attach to.</li>
  <li>Enter a label (up to 32 characters) and the size in GB.</li>
  <li>Optionally enable encryption. See <a href="/docs/volumes/volume-encryption">Volume Encryption</a> for what this means.</li>
  <li>Review the live monthly and hourly estimate, then click <strong>Create</strong>.</li>
</ol>

<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Important:</strong> The first hour is charged immediately when the volume is created. If your wallet does not have enough balance, the volume is not created.
</div>

<h3>After creation</h3>
<p>The volume is attached at the block level but is not yet visible inside the operating system. To make the storage usable you must format and mount it. Follow the steps in <a href="/docs/volumes/mounting-volumes">Mounting &amp; Formatting Volumes</a>.</p>',
'How to create a block storage volume attached to a VPS, including the upfront creation charge.', 1, TRUE
FROM documentation_categories
WHERE slug = 'volumes'
ON CONFLICT DO NOTHING;

-- Article 2: Managing Volumes
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Managing Volumes', 'managing-volumes',
'<h2>Managing Volumes</h2>
<p>Once a volume exists you can resize it, detach it, reattach it to another instance, or delete it. All of these actions are available from the Volumes page and the per-VPS Volumes tab.</p>

<h3>Resizing a volume</h3>
<p>You can increase a volume''s size, but you cannot shrink it. The new size must be larger than the current size and within the maximum allowed by {{COMPANY_NAME}}.</p>
<ol>
  <li>Open the volume''s actions and choose <strong>Resize</strong>.</li>
  <li>Enter the new, larger size in GB.</li>
  <li>Review the updated estimate and confirm.</li>
</ol>
<p>The higher rate takes effect from the next billing cycle. After a resize completes you also need to grow the filesystem inside the instance to see the new space — see <a href="/docs/volumes/mounting-volumes">Mounting &amp; Formatting Volumes</a>.</p>

<h3>Detaching a volume</h3>
<p>Detaching disconnects a volume from its instance so it can be moved. The data on the volume is preserved and the volume becomes portable.</p>
<ol>
  <li>Open the volume''s actions and choose <strong>Detach</strong>.</li>
  <li>Confirm the prompt.</li>
</ol>
<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Warning:</strong> A detached volume keeps billing. Detaching does not pause or stop charges — the volume is still provisioned and consuming storage. Delete the volume to stop billing.
</div>
<p>Detach is processed by the block storage provider and can take a few seconds. If it takes longer than expected, {{COMPANY_NAME}} will let you know to wait a moment and try again.</p>

<h3>Attaching a detached volume</h3>
<p>You can attach a detached volume to another instance in the same region.</p>
<ol>
  <li>Open the detached volume''s actions and choose <strong>Attach</strong>.</li>
  <li>Select an eligible instance. Only instances in the same region are shown.</li>
  <li>Confirm the attach.</li>
</ol>
<p>If no instances are listed, the volume''s region has no matching instances, or they have reached their volume limit.</p>

<h3>Deleting a volume</h3>
<p>Deleting a volume permanently destroys it and all data on it. This cannot be undone.</p>
<ol>
  <li>Open the volume''s actions and choose <strong>Delete</strong>.</li>
  <li>Confirm the prompt. If the volume is attached, it is detached first, then deleted.</li>
</ol>
<p>{{COMPANY_NAME}} finalizes any remaining unbilled hours at delete time and then stops billing. The volume moves through the <em>Deleting</em> and then <em>Deleted</em> status.</p>

<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Warning:</strong> Deleting a volume erases everything on it. Move any data you want to keep before deleting, and consider a backup or snapshot first.
</div>',
'How to resize, detach, reattach, and delete volumes, and how each action affects billing.', 2, TRUE
FROM documentation_categories
WHERE slug = 'volumes'
ON CONFLICT DO NOTHING;

-- Article 3: Mounting & Formatting Volumes
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Mounting & Formatting Volumes', 'mounting-volumes',
'<h2>Mounting &amp; Formatting Volumes</h2>
<p>A newly created volume (or a newly attached detached volume) is connected at the block level but is not yet usable inside the operating system. You need to format it, mount it, and add it to your filesystem table so it survives a reboot.</p>

<h3>1. Identify the volume device</h3>
<p>After attaching, log in to the instance over SSH and list block devices to find the new volume:</p>
<pre><code>lsblk</code></pre>
<p>The volume usually appears as <code>/dev/sdb</code> (or <code>/dev/disk/by-id/scsi-...</code>). The examples below use <code>/dev/sdb</code> — replace it with your device.</p>

<h3>2. Format the volume</h3>
<p>Format an empty volume with a filesystem. ext4 is a safe default on Linux:</p>
<pre><code>sudo mkfs.ext4 /dev/sdb</code></pre>
<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Warning:</strong> Formatting erases any existing data on the device. Only format a volume that is new or whose contents you no longer need. If you reattached an existing volume, skip this step and mount it instead.
</div>

<h3>3. Create a mount point and mount</h3>
<pre><code>sudo mkdir -p /mnt/data
sudo mount /dev/sdb /mnt/data</code></pre>
<p>Your volume is now available at <code>/mnt/data</code>. Verify with:</p>
<pre><code>df -h</code></pre>

<h3>4. Persist the mount across reboots</h3>
<p>To mount the volume automatically on boot, add an entry to <code>/etc/fstab</code>. Use the stable by-id path rather than <code>/dev/sdb</code>, since device letters can change between boots:</p>
<pre><code>echo "/dev/disk/by-id/scsi-0GVPS_Volume_XXXXX /mnt/data ext4 defaults,noatime,nofail 0 2" | sudo tee -a /etc/fstab</code></pre>
<p>Replace <code>scsi-0GVPS_Volume_XXXXX</code> with the by-id path for your volume (find it under <code>/dev/disk/by-id/</code>).</p>

<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Warning:</strong> An incorrect <code>/etc/fstab</code> entry can prevent your instance from booting. Always test the entry with <code>sudo mount -a</code> before rebooting, and keep the <code>nofail</code> option so a missing volume does not block startup.
</div>

<h3>Growing the filesystem after a resize</h3>
<p>After you resize a volume to a larger size, the extra space is available at the block level but the filesystem still has its old size. Grow it to use the new space:</p>
<pre><code>sudo resize2fs /dev/sdb</code></pre>
<p>For XFS filesystems, mount the volume first and use <code>sudo xfs_growfs /mnt/data</code> instead.</p>

<h3>Unmounting before detach</h3>
<p>Before detaching a volume, unmount it cleanly to avoid corrupting data:</p>
<pre><code>sudo umount /mnt/data</code></pre>
<p>If you added an <code>/etc/fstab</code> entry, comment it out or remove it before detaching so the instance does not try to mount a missing device on the next boot.</p>',
'SSH commands to format, mount, persist, grow, and unmount a volume inside the operating system.', 3, TRUE
FROM documentation_categories
WHERE slug = 'volumes'
ON CONFLICT DO NOTHING;

-- Article 4: Volume Encryption
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Volume Encryption', 'volume-encryption',
'<h2>Volume Encryption</h2>
<p>When you create a volume you can choose to enable encryption. An encrypted volume protects the data at rest on the block storage provider''s underlying infrastructure.</p>

<h3>What encryption protects</h3>
<ul>
  <li><strong>Data at rest</strong> — the contents stored on the volume are encrypted by the provider before being written to disk.</li>
  <li><strong>Transparent to the OS</strong> — once attached, the volume behaves like any other block device. You mount and use it normally.</li>
</ul>
<p>Encryption does not change how you access the volume from your instance, and it does not require any extra keys or configuration on your side.</p>

<h3>Set at creation only</h3>
<p>Encryption is chosen when the volume is created and cannot be changed afterwards. You cannot enable encryption on an existing unencrypted volume, and you cannot disable it on an encrypted one.</p>
<ul>
  <li>To move from unencrypted to encrypted, create a new encrypted volume and copy the data across.</li>
  <li>To move from encrypted to unencrypted, create a new unencrypted volume and copy the data across.</li>
</ul>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Tip:</strong> If your workload is sensitive, default to encryption at creation. It is easier to start encrypted than to migrate later.
</div>

<h3>Performance considerations</h3>
<p>Encryption adds a small amount of processing overhead. For most workloads this is not noticeable, but it can reduce peak input/output operations per second (IOPS) on heavily loaded volumes. If your workload is extremely I/O sensitive, benchmark it both ways before committing.</p>

<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Important:</strong> Encryption does not replace good access control. Anyone who can log in to an attached instance can still read and write the mounted volume. Use it as defense in depth, not as your only protection.
</div>',
'How volume encryption works, that it is set at creation only, and its performance impact.', 4, TRUE
FROM documentation_categories
WHERE slug = 'volumes'
ON CONFLICT DO NOTHING;

-- Article 5: Volume Billing & Limits
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Volume Billing & Limits', 'volume-billing',
'<h2>Volume Billing &amp; Limits</h2>
<p>Volumes are billed independently of your VPS, based on the storage size you provision. This article explains how pricing works, when charges apply, and the limits that apply to each volume and instance.</p>

<h3>How pricing works</h3>
<p>Volume pricing is a single rate per gigabyte per month, set by {{COMPANY_NAME}} and visible in the create and resize dialogs as a live estimate.</p>
<ul>
  <li><strong>Monthly cost</strong> = per-GB monthly rate × size in GB.</li>
  <li><strong>Hourly cost</strong> = per-GB monthly rate × size in GB ÷ 730 (the number of hours in a 30-day month).</li>
</ul>
<p>Because billing is hourly, you only pay for the time a volume exists, down to the hour.</p>

<h3>When you are billed</h3>
<ul>
  <li><strong>From creation</strong> — the first hour is charged upfront when the volume is created, and hourly billing runs from there until the volume is deleted.</li>
  <li><strong>Regardless of attach state</strong> — a detached volume keeps billing. Detaching makes a volume portable, it does not stop charges.</li>
  <li><strong>Regardless of instance power</strong> — stopping or restarting the attached instance has no effect on volume billing.</li>
  <li><strong>Until deletion</strong> — when you delete a volume, any remaining unbilled full hours are charged as a final settle, and billing then stops.</li>
</ul>

<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Important:</strong> To stop paying for a volume you must delete it. Detaching it does not stop billing.
</div>

<h3>Resizing and price changes</h3>
<p>When you increase a volume''s size, the higher rate takes effect from the next billing cycle. If {{COMPANY_NAME}} changes the per-GB rate, your live estimates and ledger update to the new rate from that point onward; past charges are not re-billed.</p>

<h3>Insufficient balance</h3>
<p>If your wallet runs out while a volume is active, {{COMPANY_NAME}} records a failed billing entry and retries the same hours on the next cycle. The volume keeps running, but you should top up your balance to avoid disruption. A failed creation due to insufficient balance simply prevents the volume from being created.</p>

<h3>Limits</h3>
<p>Limits are configured by {{COMPANY_NAME}} and may differ from the defaults shown here.</p>
<table>
<thead><tr><th>Limit</th><th>Typical default</th><th>Notes</th></tr></thead>
<tbody>
<tr><td>Minimum volume size</td><td>10 GB</td><td>Whole gigabytes only.</td></tr>
<tr><td>Maximum volume size</td><td>10,240 GB (10 TB)</td><td>Provider hard cap.</td></tr>
<tr><td>Volumes per instance</td><td>8</td><td>Counts attached volumes against one VPS.</td></tr>
<tr><td>Label length</td><td>32 characters</td><td>Used to identify the volume in lists.</td></tr>
</tbody>
</table>',
'How volume pricing and hourly billing work, when charges apply, and the size and per-instance limits.', 5, TRUE
FROM documentation_categories
WHERE slug = 'volumes'
ON CONFLICT DO NOTHING;

-- Article 6: Troubleshooting Volumes
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Troubleshooting Volumes', 'troubleshooting-volumes',
'<h2>Troubleshooting Volumes</h2>
<p>Common volume problems and how to resolve them. If a problem persists after working through the steps below, open a support ticket from the dashboard.</p>

<table>
<thead><tr><th>Symptom</th><th>Likely cause</th><th>What to do</th></tr></thead>
<tbody>
<tr>
  <td>Detach returns a timeout or 504</td>
  <td>The block storage provider is taking longer than usual to complete the detach.</td>
  <td>Wait a few seconds and refresh the Volumes page. The volume usually shows as detached on its own. If it stays stuck, try again.</td>
</tr>
<tr>
  <td>Attach shows no eligible instances</td>
  <td>No instances exist in the volume''s region, or they are at their volume limit.</td>
  <td>Detach is region-scoped. Create or use an instance in the same region, or remove a volume from a full instance first.</td>
</tr>
<tr>
  <td>New volume is not visible inside the instance</td>
  <td>The volume is attached at the block level but not yet formatted or mounted.</td>
  <td>Follow <a href="/docs/volumes/mounting-volumes">Mounting &amp; Formatting Volumes</a> to format and mount it.</td>
</tr>
<tr>
  <td>Resized space does not appear</td>
  <td>The volume grew at the block level but the filesystem was not extended.</td>
  <td>Run <code>sudo resize2fs /dev/sdX</code> (ext4) or <code>sudo xfs_growfs /mnt/data</code> (XFS) inside the instance.</td>
</tr>
<tr>
  <td>Instance fails to boot after adding a volume</td>
  <td>An <code>/etc/fstab</code> entry is wrong or missing the <code>nofail</code> option.</td>
  <td>Boot into rescue or recovery, fix the fstab entry, and always test with <code>sudo mount -a</code> before rebooting.</td>
</tr>
<tr>
  <td>Create is rejected for insufficient balance</td>
  <td>The wallet does not have enough credit for the first upfront hour.</td>
  <td>Add funds from the Billing page and retry creation.</td>
</tr>
<tr>
  <td>Volume still billing after detach</td>
  <td>Expected behavior. Detaching does not stop billing.</td>
  <td>This is by design. Delete the volume to stop charges.</td>
</tr>
<tr>
  <td>Volume stuck in Creating or Deleting</td>
  <td>The provider is slow to transition, or an earlier operation did not complete.</td>
  <td>Wait a few minutes and refresh. If it remains stuck, open a support ticket.</td>
</tr>
</tbody>
</table>

<h3>When to contact support</h3>
<p>Open a support ticket if a volume is stuck in a transitional status for an extended time, if billing looks incorrect, or if a volume disappears unexpectedly. Include the volume label, the instance it was attached to, and the approximate time the problem started.</p>',
'Common volume problems, their likely causes, and the steps to resolve each one.', 6, TRUE
FROM documentation_categories
WHERE slug = 'volumes'
ON CONFLICT DO NOTHING;

-- Article 7: Best Practices
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Volume Best Practices', 'volume-best-practices',
'<h2>Volume Best Practices</h2>
<p>Volumes are durable and flexible, but a few habits will keep your data safe and your spend predictable.</p>

<h3>Protect your data</h3>
<ul>
  <li><strong>Never treat a volume as your only copy</strong> — block storage is reliable but not invulnerable. Keep backups or snapshots of anything important.</li>
  <li><strong>Back up before destructive actions</strong> — always snapshot or copy data before resizing, detaching, or deleting a volume.</li>
  <li><strong>Unmount before detach</strong> — run <code>sudo umount</code> and wait for it to finish before detaching to avoid corrupting open files.</li>
  <li><strong>Encrypt sensitive workloads at creation</strong> — you cannot enable encryption later, so decide up front. See <a href="/docs/volumes/volume-encryption">Volume Encryption</a>.</li>
</ul>

<h3>Keep spend predictable</h3>
<ul>
  <li><strong>Delete volumes you no longer need</strong> — detached volumes keep billing. If you are done with one, delete it.</li>
  <li><strong>Right-size your volumes</strong> — start with the size you need now and grow later. Remember you can only grow, not shrink, so avoid over-provisioning.</li>
  <li><strong>Review the Volumes page regularly</strong> — check the summary cards for total capacity and detached volumes so nothing is billing without your knowledge.</li>
  <li><strong>Watch the live estimate</strong> — the create and resize dialogs show monthly and hourly cost before you confirm.</li>
</ul>

<h3>Operational hygiene</h3>
<ul>
  <li><strong>Use clear labels</strong> — name volumes by purpose or instance so they are easy to identify in lists.</li>
  <li><strong>Use stable device paths</strong> — reference volumes by their <code>/dev/disk/by-id/...</code> path in <code>/etc/fstab</code>, not <code>/dev/sdX</code>, which can change between boots.</li>
  <li><strong>Add <code>nofail</code> to fstab entries</strong> — so a missing volume does not block your instance from booting.</li>
  <li><strong>Plan region placement up front</strong> — a volume can only attach to instances in its own region. Put volumes near the instances that will use them.</li>
</ul>

<h3>Detach vs delete</h3>
<table>
<thead><tr><th>Action</th><th>Data</th><th>Billing</th><th>When to use</th></tr></thead>
<tbody>
<tr><td>Detach</td><td>Kept</td><td>Continues</td><td>You want to move the volume to another instance in the same region.</td></tr>
<tr><td>Delete</td><td>Destroyed</td><td>Stops</td><td>You are finished with the volume and its data.</td></tr>
</tbody>
</table>',
'Practical guidance for keeping volume data safe, spend predictable, and operations clean.', 7, TRUE
FROM documentation_categories
WHERE slug = 'volumes'
ON CONFLICT DO NOTHING;
