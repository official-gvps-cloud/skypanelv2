-- Migration 084: Add VPS Rescue Mode article to the VPS Guide category
--
-- The VPS rescue system (rescue environment boot, password reset, SSH bootstrap,
-- recovery cheatsheet) shipped in commits cdca9b1 / 18def39 but was not yet
-- documented in the customer-facing /docs knowledge base. This migration adds
-- a single article under the existing `vps-guide` category (created in
-- migration 036, expanded in 037/038/043).
--
-- Copy is provider-neutral (matches the repo convention enforced by
-- migrations 046/039 and the providerDisplay helper). The {{COMPANY_NAME}}
-- token is resolved client-side by renderDocHtml()
-- (src/pages/docs/lib/docsContent.ts) from the live BRAND_NAME constant, the
-- same source the rest of the app uses.

INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'VPS Rescue Mode', 'vps-rescue-mode',
'<h2>What is rescue mode?</h2>
<p>Rescue mode boots your VPS into a lightweight, in-memory recovery environment instead of its normal operating system. From there you can mount your disks, repair filesystems, recover from a broken boot configuration, or reset a password you have lost access to. Your installed operating system and all data on the disks are untouched — rescue mode only changes what is running in memory.</p>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Tip:</strong> Rescue mode is the right tool when your VPS will not boot, when you have lost the root password, or when a configuration change has left the system unbootable. It is <em>not</em> for routine maintenance — for that, connect normally and use the regular <a href="/docs/vps-guide/connecting">SSH connection</a>.
</div>

<h2>When to use it</h2>
<ul>
  <li><strong>Filesystem corruption</strong> — run <code>fsck</code> on a disk that will not mount, or recover from a forced reboot.</li>
  <li><strong>Forgotten root password</strong> — boot the recovery environment, mount the OS disk, chroot into it, and run <code>passwd</code>.</li>
  <li><strong>Broken boot configuration</strong> — edit <code>/etc/fstab</code>, fix a bootloader, or remove a misbehaving service file.</li>
  <li><strong>Bad kernel or driver</strong> — boot a known-good environment, then fix or uninstall the kernel that will not start.</li>
  <li><strong>Install recovery tools</strong> — use <code>apt</code> in the recovery environment to install utilities you need for a repair.</li>
</ul>

<h2>How to enter rescue mode</h2>
<ol>
  <li><strong>Power off the VPS.</strong> The Rescue action is only available when the server is stopped. If it is still running, use <strong>Shutdown</strong> from the VPS detail page and wait for the status to show <em>offline</em>.</li>
  <li>On the VPS detail page, click <strong>Rescue</strong> in the action bar.</li>
  <li>Optionally set a <strong>recovery password</strong> (8–128 characters). This is the password you will use to log in to the recovery environment as <code>root</code>. If you skip this, {{COMPANY_NAME}} generates a one-time SSH key for passwordless access instead.</li>
  <li>If your VPS has additional disks or block storage volumes, configure the <strong>disk-to-slot mapping</strong>. The boot disk is selected by default; add any extra disks or volumes you want access to.</li>
  <li>Confirm by typing the instance label exactly as shown.</li>
  <li>Wait for the platform to boot the instance into the recovery environment. This usually takes 30–90 seconds.</li>
</ol>

<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Warning:</strong> Once the server is in rescue mode it is <em>not</em> running your normal operating system. Any service depending on it (web server, database, game server, etc.) is offline until you exit rescue mode.
</div>

<h2>Connecting via SSH</h2>
<p>After rescue mode is active, the SSH tab on the VPS detail page switches to a <strong>Recovery Terminal</strong>. You can connect two ways:</p>

<h3>Using the in-house terminal</h3>
<ol>
  <li>Open the <strong>SSH</strong> tab on the VPS detail page.</li>
  <li>Click <strong>Connect</strong>. A browser-based terminal opens (powered by Xterm.js).</li>
  <li>Log in as <code>root</code> with the recovery password you set, or accept the auto-injected one-time key if you did not set a password.</li>
</ol>

<h3>Using your own SSH client</h3>
<p>If you prefer to use your own terminal:</p>
<pre><code>ssh root@your-server-ip</code></pre>
<p>Use the recovery password you set, or your own key if the recovery environment accepted one. The server is the same one you normally connect to — the difference is that it is now running the recovery environment.</p>

<p>For the general connection flow (host key prompts, port overrides, troubleshooting), see <a href="/docs/vps-guide/connecting">Connecting to Your VPS</a>.</p>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Note:</strong> If you did not set a recovery password, the in-house terminal still works — it uses a one-time key that the platform injects into the recovery environment automatically. To connect from your own SSH client in that case, you will need a recovery password.
</div>

<h2>Common recovery tasks</h2>
<p>The commands below assume your OS disk is <code>/dev/sda</code>. Replace it with the actual device if your layout is different. You can find the correct device with <code>lsblk</code>.</p>

<h3>Check a filesystem for errors</h3>
<p>First, confirm the disk is not already mounted — <code>fsck</code> on a mounted disk will cause damage.</p>
<pre><code>df -h
e2fsck -f /dev/sda</code></pre>

<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Warning:</strong> Never run <code>fsck</code> on a mounted disk. Run <code>df -h</code> first and confirm the target disk is not listed. Running <code>fsck</code> on a live filesystem can corrupt it.
</div>

<h3>Mount a disk to read or edit files</h3>
<pre><code>mkdir -p /media/sda
mount -o barrier=0 /dev/sda /media/sda
ls /media/sda</code></pre>
<p>Unmount with <code>umount /media/sda</code> when you are done.</p>

<h3>Chroot into the installed operating system</h3>
<p>Use chroot to run commands as if you were logged into the installed system — for example, to reset the normal root password or repair a package.</p>
<pre><code>mount -o exec,barrier=0 /dev/sda /media/sda
cd /media/sda
mount -t proc proc proc/
mount -t sysfs sys sys/
mount -o bind /dev dev/
mount -t devpts pts dev/pts/
chroot /media/sda /bin/bash
passwd
exit
umount /dev/sda</code></pre>

<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Important:</strong> Always <code>exit</code> the chroot and <code>umount</code> the disk before exiting rescue mode. Unmounting cleanly prevents filesystem errors on the next boot.
</div>

<h3>Reset the normal root password</h3>
<p>If you forgot your VPS root password, chroot into the disk and run <code>passwd</code>:</p>
<pre><code>mount -o exec,barrier=0 /dev/sda /media/sda
cd /media/sda
mount -t proc proc proc/
mount -t sysfs sys sys/
mount -o bind /dev dev/
mount -t devpts pts dev/pts/
chroot /media/sda /bin/bash
passwd
exit
umount /dev/sda</code></pre>
<p>The new password takes effect on the next normal boot of the VPS.</p>

<h3>Start SSH manually</h3>
<p>Use only if the automatic SSH setup did not run. This sets the root password in the recovery environment and starts the SSH server so you can connect from your own terminal.</p>
<pre><code>passwd
service ssh start</code></pre>

<h3>Install recovery tools</h3>
<p>The recovery environment is Debian-based. You can install any tool you need for the repair:</p>
<pre><code>apt update
apt install htop</code></pre>

<h3>Edit <code>/etc/fstab</code> for a missing device</h3>
<p>If your instance will not boot because of a bad <code>/etc/fstab</code> entry, mount the disk, edit the file, and unmount:</p>
<pre><code>mount -o barrier=0 /dev/sda /media/sda
nano /media/sda/etc/fstab
umount /dev/sda</code></pre>
<p>Add the <code>nofail</code> option to any volume entry so a missing device does not block boot in the future.</p>

<h2>Recovery password is also applied to the boot disk</h2>
<p>If you set a recovery password when entering rescue mode, {{COMPANY_NAME}} also applies that password to the OS boot disk. This means the same password works on the installed operating system after you exit rescue mode — useful if your goal was to set a new root password for the normal system.</p>

<p>If you did not set a recovery password, the boot disk password is left unchanged.</p>

<h2>How to exit rescue mode</h2>
<ol>
  <li>Make sure you have <code>exit</code>ed any chroot and <code>umount</code>ed all disks you mounted. Forgetting to unmount can corrupt data on the next boot.</li>
  <li>Disconnect from the SSH session if you are using your own client.</li>
  <li>On the VPS detail page, click <strong>Exit Rescue Mode</strong> in the rescue banner.</li>
  <li>Confirm the prompt. The platform shuts down the recovery environment and reboots the instance into its normal operating system.</li>
</ol>

<p>The reboot usually takes 30–60 seconds. The status on the VPS detail page will return to <em>running</em> when the normal operating system is back online. All rescue-specific state is cleared automatically on exit.</p>

<div class="border rounded-lg p-4 bg-destructive/10 my-4">
<strong>Warning:</strong> Exiting rescue mode is a hard restart. Any process running in the recovery environment is terminated, and the normal operating system boots fresh. Plan this for a maintenance window if your workload is sensitive.
</div>

<h2>Troubleshooting</h2>
<table>
<thead><tr><th>Symptom</th><th>Likely cause</th><th>What to do</th></tr></thead>
<tbody>
<tr>
  <td>Rescue button is disabled</td>
  <td>The VPS is still running, or is in a transitional state (rebooting, migrating, resizing).</td>
  <td>Shutdown the VPS and wait for the status to show <em>offline</em>. Try again once it is fully stopped.</td>
</tr>
<tr>
  <td>Rescue takes longer than two minutes to start</td>
  <td>The platform is waiting for the instance to finish booting into the recovery environment.</td>
  <td>Wait up to three minutes. If the banner still does not appear, refresh the page and check the status. If the instance is <em>running</em> but the banner is missing, exit the current state and try rescue again.</td>
</tr>
<tr>
  <td>Cannot connect to the recovery environment over SSH</td>
  <td>You skipped the recovery password and your own SSH client does not have the auto-injected key.</td>
  <td>Use the in-house terminal in the dashboard, or exit rescue mode and re-enter it with a recovery password set.</td>
</tr>
<tr>
  <td>Disks are not visible inside the recovery environment</td>
  <td>You did not map them when entering rescue mode.</td>
  <td>Exit rescue mode, then re-enter with the disk-to-slot mapping configured for each disk or volume you need.</td>
</tr>
<tr>
  <td>Filesystem reports errors after exiting rescue</td>
  <td>A disk was not cleanly unmounted before exit.</td>
  <td>Re-enter rescue mode, run <code>fsck</code> on the affected disk, and unmount cleanly before exiting again.</td>
</tr>
</tbody>
</table>

<p>For other issues, open a support ticket from the dashboard and include the VPS label, the time you entered rescue mode, and any error messages shown on the page.</p>',
'Boot your VPS into a recovery environment to repair filesystems, reset passwords, and recover from boot failures.', 9, TRUE
FROM documentation_categories
WHERE slug = 'vps-guide'
ON CONFLICT DO NOTHING;
