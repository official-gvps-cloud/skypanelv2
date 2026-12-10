# VPS Rescue Mode

Emergency recovery environment for VPS instances — filesystem repair, password recovery, and system diagnostics via an in-house SSH terminal.

## Overview

Rescue mode boots a VPS instance into a lightweight Debian-based recovery environment instead of its normal operating system. This gives customers low-level access to their disks for tasks like:

- Filesystem checks and repair (`fsck`)
- Mounting disks to inspect or edit files
- Resetting a forgotten root password via `chroot`
- Installing recovery tools with `apt`
- Starting a manually-configured SSH server

The platform tracks rescue state app-side (the provider API has no "rescue mode" flag on instances) and injects SSH credentials into the recovery environment automatically via the serial console gateway, so the built-in SSH terminal works out of the box.

## User Flow

1. **Power off** the VPS (must be stopped)
2. Click **Rescue** in the action bar → enter rescue dialog opens
3. Optionally set a **recovery password** and configure **disk-to-slot mappings**
4. Confirm by typing the instance label → platform boots into recovery environment
5. **Recovery Terminal** tab activates — SSH connects via the serial console gateway
6. Run recovery commands using the built-in **Recovery Cheatsheet** (copyable recipes)
7. Click **Exit Rescue Mode** → instance reboots into its normal OS

## Enter Rescue Mode

**Endpoint:** `POST /api/vps/:id/rescue`

### Pre-flight checks

- Instance must be in `stopped` or `offline` status (not busy/migrating/resizing)
- User must have `vps_manage` permission (or admin role)
- `devices` mapping validated: slots `sda`–`sdg` → `{ disk_id }` or `{ volume_id }`
- Optional `rescuePassword`: 8–128 characters

### Bootstrap flow

```
1. Boot into recovery environment via provider API

2. Apply recovery password to boot disk (optional, belt-and-braces)
   → Password works on normal OS after exiting rescue too

3. Serial console gateway bootstrap (credential injection)
   → Two credential paths:

   PASSWORD PATH (customer set a password):
     ssh <gateway> → writes: echo 'root:<password>' | chpasswd && service ssh start

   KEY PATH (default, no password):
     a. Generate ed25519 keypair (api/lib/rescueKey.ts)
     b. Store encrypted private key in rescue_ssh_private_key_enc
     c. Inject public key into /root/.ssh/authorized_keys
     d. Start sshd

4. Mark rescue_active = true, status = 'offline'
```

### Error codes

| Code | HTTP | Meaning |
|------|------|---------|
| `rescue.bootstrap_unavailable` | 503 | Serial console gateway credentials not configured on the platform |
| `rescue.bootstrap_failed` | 502 | Bootstrap command failed — instance is in recovery environment but SSH may not work |
| `rescue.disk_password_failed` | 502 | Recovery environment booted but password couldn't be applied to boot disk |
| `INSTANCE_BUSY` | 409 | Instance is in a transitional state (migrating, resizing, etc.) |
| `NOT_OFFLINE` | 409 | Instance must be powered off first |

> If bootstrap fails, the instance is already booted into the recovery environment but the app reports it as not-in-rescue. The customer can power-cycle to escape.

## SSH Access During Rescue

Both the WebSocket SSH bridge (`sshBridge.ts`) and HTTP/SSE bridge (`sshHttp.ts`) use the same credential selection logic:

```
Is rescue_active = true?
  ├─ YES → Are serial console gateway env vars configured?
  │         ├─ YES → Serial console gateway transport:
  │         │        Connect to regional gateway host
  │         │        Authenticate with platform private key
  │         │        Write <instance-label>\n to attach to serial console
  │         └─ NO  → Direct-IP fallback:
  │                   Use rescue_password_enc or rescue_ssh_private_key_enc
  │                   SSH directly to VPS public IP (may fail if no public IP)
  └─ NO  → Normal SSH (instance public IP + normal credentials)
```

### Login credentials (shown in SSH tab during rescue)

- **Username:** `root`
- **Password:** The recovery password the customer set (if any)
- **Key-based:** Auto-generated ed25519 key (if no password was set)

## Exit Rescue Mode

**Endpoint:** `POST /api/vps/:id/rescue/exit`

```
1. Shut down the instance via provider API
2. Poll until status = "offline" (60s timeout)
3. Boot the instance normally via provider API
4. Poll until status = "running" (120s timeout)
5. Clear all rescue columns:
   - rescue_active = false
   - rescue_started_at = null
   - rescue_password_enc = null
   - rescue_ssh_private_key_enc = null
   - rescue_bootstrap_completed_at = null
   - rescue_bootstrap_error = null
   - status = 'running'
6. Log vps.rescue_exited activity event
```

## Recovery Cheatsheet

The built-in `RecoveryCheatsheet` component (`src/pages/vps-detail/RecoveryCheatsheet.tsx`) provides copyable command recipes for common tasks:

| Task | What it does |
|------|-------------|
| Filesystem check (fsck) | Verify and repair filesystem corruption |
| Mount disks | Attach a disk to read/write its files |
| Change root (chroot) | Run commands as if logged into the installed system |
| Install packages (apt) | Install recovery tools from the Debian repos |
| Start SSH in recovery | Manual SSH setup if bootstrap failed |
| Reset normal root password | Chroot into disk and run `passwd` |
| Unmount before exit | Clean unmount before exiting rescue mode |

## Database Schema

Rescue state is tracked on `vps_instances` via two migrations:

### Migration 082 — Rescue Mode Basics

| Column | Type | Default | Description |
|--------|------|---------|-------------|
| `rescue_active` | `boolean` | `false` | True when instance is booted into recovery environment |
| `rescue_started_at` | `timestamptz` | `null` | When the current rescue session started (cleared on exit) |
| `rescue_password_enc` | `text` | `null` | Encrypted recovery SSH password (separate from normal root password) |

### Migration 083 — SSH Key & Bootstrap Tracking

| Column | Type | Default | Description |
|--------|------|---------|-------------|
| `rescue_ssh_private_key_enc` | `text` | `null` | Encrypted ed25519 private key for passwordless rescue SSH (cleared on exit) |
| `rescue_bootstrap_completed_at` | `timestamptz` | `null` | When the serial console bootstrap last succeeded |
| `rescue_bootstrap_error` | `text` | `null` | Internal error code for last bootstrap failure (never shown to customers) |

## API Routes

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/vps/:id/rescue` | Enter rescue mode (boot into recovery environment, bootstrap SSH) |
| `POST` | `/api/vps/:id/rescue/exit` | Exit rescue mode (shutdown, reboot normally, clear rescue state) |

### Instance detail response fields

The `GET /api/vps/:id` response includes:

- `rescueActive` — boolean, whether rescue mode is active
- `rescueStartedAt` — ISO timestamp of rescue session start
- `recoveryBootstrapCompletedAt` — ISO timestamp of last successful bootstrap
- `rescueBootstrapError` — internal error code (if bootstrap failed)

## Configuration

Two environment variables control the serial console gateway integration (both optional, but required for the built-in SSH terminal during rescue):

| Variable | Description |
|----------|-------------|
| `LISH_SSH_USERNAME` | Platform SSH username for serial console gateway authentication |
| `LISH_SSH_PRIVATE_KEY` | OpenSSH/PEM private key for serial console gateway authentication |

At startup, the platform warns if these are not configured. Without them, rescue mode SSH returns `rescue.bootstrap_unavailable` (503).

See `repo-docs/ENVIRONMENT_VARIABLES.md` for setup instructions.

## Activity Logging

| Event Type | When |
|------------|------|
| `vps.rescue_started` | After successful rescue bootstrap and `rescue_active = true` |
| `vps.rescue_exited` | After instance reboots normally and rescue columns are cleared |

Both events include `instanceId` in metadata and suppress user notifications.

## Key Files

| File | Role |
|------|------|
| `api/routes/vps/rescue.ts` | Enter/exit rescue routes, bootstrap logic |
| `api/lib/rescueKey.ts` | Ed25519 keypair generation for passwordless rescue SSH |
| `api/services/sshBridge.ts` | WebSocket SSH bridge with serial console gateway transport for rescue |
| `api/routes/sshHttp.ts` | HTTP/SSE SSH bridge with serial console gateway transport for rescue |
| `api/services/linodeService.ts` | `rescueLinodeInstance()`, `runLishBootstrap()`, `getLishGatewayHost()`, `resetDiskPassword()` |
| `src/pages/VPSDetail.tsx` | Rescue dialog, banner, SSH terminal integration |
| `src/pages/vps-detail/RecoveryCheatsheet.tsx` | Copyable recovery command recipes |
| `migrations/082_vps_rescue_mode.sql` | Adds `rescue_active`, `rescue_started_at`, `rescue_password_enc` |
| `migrations/083_vps_rescue_ssh_key.sql` | Adds `rescue_ssh_private_key_enc`, `rescue_bootstrap_completed_at`, `rescue_bootstrap_error` |
