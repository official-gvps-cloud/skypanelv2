import express, { type Request, type Response } from "express";
import { query } from "../../lib/database.js";
import { encryptSecret } from "../../lib/crypto.js";
import { handleProviderError } from "../../lib/errorHandling.js";
import { logActivity } from "../../services/activityLogger.js";
import { linodeService } from "../../services/linodeService.js";
import { RoleService } from "../../services/roles.js";
import { config } from "../../config/index.js";
import { generateRescueKeypair } from "../../lib/rescueKey.js";
import { isPlatformIncludedConfig } from "../../lib/platformInstance.js";
import {
	isInstanceBusy,
	getSuspendedPowerBlock,
	loadProviderTokenById,
} from "./shared/utils.js";

const router = express.Router();

const ALLOWED_SLOTS = new Set(["sda", "sdb", "sdc", "sdd", "sde", "sdf", "sdg"]);
const RESCUE_PASSWORD_MIN = 8;
const RESCUE_PASSWORD_MAX = 128;
const SHUTDOWN_POLL_TIMEOUT_MS = 60_000;
const BOOT_POLL_TIMEOUT_MS = 120_000;
const LISH_BOOTSTRAP_POLL_TIMEOUT_MS = 180_000;
const POLL_INTERVAL_MS = 3_000;

async function resolveVpsInstance(
	req: Request,
	res: Response,
	permission: "vps_manage" | "vps_view" = "vps_manage",
) {
	const { id } = req.params;
	const user = (req as any).user;
	const userId = user.id;
	const userRole = user.role;
	const organizationId = user.organizationId;

	if (userRole !== "admin") {
		const hasPermission = await RoleService.checkPermission(
			userId,
			organizationId,
			permission,
		);
		if (!hasPermission) {
			res
				.status(403)
				.json({ error: "Insufficient permissions", required: permission });
			return null;
		}
	}

	let rowRes;
	if (userRole === "admin") {
		rowRes = await query("SELECT * FROM vps_instances WHERE id = $1", [id]);
	} else {
		rowRes = await query(
			"SELECT * FROM vps_instances WHERE id = $1 AND organization_id = $2",
			[id, organizationId],
		);
	}

	if (rowRes.rows.length === 0) {
		res.status(404).json({ error: "Instance not found" });
		return null;
	}

	const row = rowRes.rows[0];
	if (isPlatformIncludedConfig(row.configuration)) {
		res.status(404).json({ error: "Instance not found" });
		return null;
	}
	const providerInstanceId = Number(row.provider_instance_id);
	if (!Number.isFinite(providerInstanceId)) {
		res.status(400).json({ error: "Instance is missing provider reference" });
		return null;
	}

	return { row, providerInstanceId, user };
}

function validateDevices(
	devices: unknown,
): Record<string, { disk_id?: number; volume_id?: number }> | null {
	if (devices === undefined || devices === null) {
		return {};
	}
	if (typeof devices !== "object" || Array.isArray(devices)) {
		return null;
	}

	const result: Record<string, { disk_id?: number; volume_id?: number }> = {};
	for (const [slot, value] of Object.entries(devices as Record<string, unknown>)) {
		if (!ALLOWED_SLOTS.has(slot)) {
			return null;
		}
		if (value === null || value === undefined) {
			continue;
		}
		if (typeof value !== "object" || Array.isArray(value)) {
			return null;
		}
		const entry = value as { disk_id?: unknown; volume_id?: unknown };
		const hasDisk = entry.disk_id !== undefined && entry.disk_id !== null;
		const hasVol = entry.volume_id !== undefined && entry.volume_id !== null;
		if (hasDisk && hasVol) {
			return null;
		}
		const mapped: { disk_id?: number; volume_id?: number } = {};
		if (hasDisk) {
			if (typeof entry.disk_id !== "number" || !Number.isFinite(entry.disk_id)) {
				return null;
			}
			mapped.disk_id = entry.disk_id;
		}
		if (hasVol) {
			if (typeof entry.volume_id !== "number" || !Number.isFinite(entry.volume_id)) {
				return null;
			}
			mapped.volume_id = entry.volume_id;
		}
		result[slot] = mapped;
	}
	return result;
}

async function loadProviderApiToken(
	providerId: string | null | undefined,
): Promise<string | null> {
	if (!providerId) return null;
	try {
		return await loadProviderTokenById(String(providerId), "linode");
	} catch (err) {
		console.warn("Failed to load provider token for rescue:", err);
		return null;
	}
}

async function pollForStatus(
	providerInstanceId: number,
	target: string,
	timeoutMs: number,
	apiToken?: string | null,
): Promise<string> {
	const start = Date.now();
	while (Date.now() - start < timeoutMs) {
		await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
		const detail = await linodeService.getLinodeInstance(
			providerInstanceId,
			apiToken || undefined,
		);
		const status = String(detail.status || "").toLowerCase();
		if (status === target) return status;
	}
	throw new Error(`Timed out waiting for instance to reach status '${target}'`);
}

/**
 * Bootstrap the recovery environment via LISH-via-SSH so the in-house SSH
 * terminal (and any SSH client) can connect to the recovery environment.
 * Two paths:
 *
 *   1. Customer set a rescue password → set root's password and start sshd.
 *   2. Customer did not set a password  → generate an ed25519 keypair, store
 *      the encrypted private key, and inject the public key into
 *      /root/.ssh/authorized_keys, then start sshd.
 *
 * Failures are written to `rescue_bootstrap_error` for ops visibility, but the
 * caller decides what status code to return. We do NOT leak Lish error text
 * to the customer.
 */
async function runRescueBootstrap(
	providerInstanceId: number,
	instanceId: string,
	passwordPlaintext: string | null,
	apiToken: string | null,
): Promise<{ ok: true } | { ok: false; reason: string }> {
	if (!config.LISH_SSH_USERNAME || !config.LISH_SSH_PRIVATE_KEY) {
		await query(
			`UPDATE vps_instances
			 SET rescue_bootstrap_error = $2
			 WHERE id = $1`,
			[instanceId, "platform_lish_key_unconfigured"],
		).catch(() => {});
		return { ok: false, reason: "platform_lish_key_unconfigured" };
	}

	let command: string;
	let sshKeyEncToStore: string | null = null;
	try {
		if (passwordPlaintext) {
			const safe = String(passwordPlaintext).replace(/'/g, "'\\''");
			command = `echo 'root:${safe}' | chpasswd && service ssh start`;
		} else {
			const kp = generateRescueKeypair();
			sshKeyEncToStore = encryptSecret(kp.privateKeyPem);
			const safePub = kp.publicKeyOpenSsh.replace(/'/g, "'\\''");
			command =
				`mkdir -p /root/.ssh && echo '${safePub}' >> /root/.ssh/authorized_keys` +
				` && chmod 600 /root/.ssh/authorized_keys && service ssh start`;
		}
	} catch (err) {
		return {
			ok: false,
			reason: `bootstrap_command_build_failed:${(err as Error).message || String(err)}`,
		};
	}

	if (sshKeyEncToStore) {
		await query(
			`UPDATE vps_instances
			 SET rescue_ssh_private_key_enc = $2
			 WHERE id = $1`,
			[instanceId, sshKeyEncToStore],
		);
	}

	try {
		await pollForStatus(
			providerInstanceId,
			"running",
			LISH_BOOTSTRAP_POLL_TIMEOUT_MS,
			apiToken,
		);
	} catch (err) {
		const reason = `instance_not_running_in_time:${(err as Error).message || String(err)}`;
		await query(
			`UPDATE vps_instances SET rescue_bootstrap_error = $2 WHERE id = $1`,
			[instanceId, reason],
		).catch(() => {});
		return { ok: false, reason };
	}

	try {
		await linodeService.runLishBootstrap(
			providerInstanceId,
			command,
			apiToken || undefined,
		);
	} catch (err) {
		const reason = `lish_bootstrap_failed:${(err as Error).message || String(err)}`;
		await query(
			`UPDATE vps_instances SET rescue_bootstrap_error = $2 WHERE id = $1`,
			[instanceId, reason],
		).catch(() => {});
		return { ok: false, reason };
	}

	await query(
		`UPDATE vps_instances
		 SET rescue_bootstrap_completed_at = now(),
		     rescue_bootstrap_error = null
		 WHERE id = $1`,
		[instanceId],
	).catch(() => {});

	return { ok: true };
}

router.post("/:id/rescue", async (req: Request, res: Response) => {
	try {
		const ctx = await resolveVpsInstance(req, res);
		if (!ctx) return;

		if (isInstanceBusy(ctx.row.status)) {
			return res.status(409).json({
				error: `This server is currently ${ctx.row.status}. Please wait for that operation to finish before entering rescue mode.`,
				code: "INSTANCE_BUSY",
				status: ctx.row.status,
			});
		}

		const rescueBlock = await getSuspendedPowerBlock(ctx.row);
		if (rescueBlock) {
			return res.status(rescueBlock.status).json(rescueBlock.body);
		}

		if (ctx.row.status && String(ctx.row.status).toLowerCase() !== "stopped" && String(ctx.row.status).toLowerCase() !== "offline") {
			return res.status(409).json({
				error: "Server must be powered off before entering rescue mode.",
				code: "NOT_OFFLINE",
				status: ctx.row.status,
			});
		}

		const devices = validateDevices((req.body as any)?.devices);
		if (devices === null) {
			return res.status(400).json({
				error:
					"devices must be an object mapping sda–sdg to { disk_id } or { volume_id }",
			});
		}

		const rawPassword = (req.body as any)?.rescuePassword;
		let rescuePasswordEnc: string | null = null;
		let passwordPlaintext: string | null = null;
		if (rawPassword !== undefined && rawPassword !== null && rawPassword !== "") {
			if (
				typeof rawPassword !== "string" ||
				rawPassword.length < RESCUE_PASSWORD_MIN ||
				rawPassword.length > RESCUE_PASSWORD_MAX
			) {
				return res.status(400).json({
					error: `rescuePassword must be between ${RESCUE_PASSWORD_MIN} and ${RESCUE_PASSWORD_MAX} characters`,
				});
			}
			passwordPlaintext = rawPassword;
			rescuePasswordEnc = encryptSecret(rawPassword);
		}

		const providerApiToken = await loadProviderApiToken(ctx.row.provider_id);

		await linodeService.rescueLinodeInstance(
			ctx.providerInstanceId,
			devices,
			providerApiToken || undefined,
		);

		// Disk password reset (belt-and-braces): apply the customer's recovery
		// password to the boot disk so it also works on the normal OS after
		// they exit rescue. Runs BEFORE the LISH bootstrap and BEFORE committing
		// `rescue_active = true` so failures don't leave a half-started row.
		let passwordAppliedToDisk = false;
		if (passwordPlaintext) {
			const osDiskId = (ctx.row as any).os_disk_id;
			if (osDiskId && Number.isFinite(Number(osDiskId))) {
				try {
					await linodeService.resetDiskPassword(
						ctx.providerInstanceId,
						Number(osDiskId),
						passwordPlaintext,
						providerApiToken || undefined,
					);
					passwordAppliedToDisk = true;
				} catch (diskPwErr) {
					console.warn(
						"[rescue] Failed to reset boot disk password:",
						(diskPwErr as Error).message,
						"instanceId=",
						ctx.row.id,
					);
					return res.status(502).json({
						error:
							"The server entered its recovery environment, but the platform could not apply the recovery password to the boot disk. Your disks are safe — please try again or contact support.",
						code: "rescue.disk_password_failed",
						rescueActive: false,
						passwordSet: rescuePasswordEnc !== null,
					});
				}
			} else {
				console.warn(
					"[rescue] No os_disk_id on row, skipping disk password reset. instanceId=",
					ctx.row.id,
				);
			}
		}

		// LISH bootstrap: type a one-liner into the recovery environment's
		// serial console to set a known root password + start sshd. This is
		// the only documented way to make the in-house SSH terminal (and any
		// SSH client) work during rescue mode. Runs BEFORE committing
		// `rescue_active = true` so a failed bootstrap does not leave a
		// half-started row that the frontend would optimistically treat as
		// "rescue is live."
		//
		// Trade-off: if the bootstrap fails, the underlying instance is
		// already booted into the recovery environment but the app reports
		// it as not-in-rescue. The customer can power-cycle the instance to
		// escape the recovery environment and boot their normal OS.
		const bootstrap = await runRescueBootstrap(
			ctx.providerInstanceId,
			String(ctx.row.id),
			passwordPlaintext,
			providerApiToken,
		);
		if (bootstrap.ok === false) {
			const reason = bootstrap.reason;
			console.warn(
				"[rescue] Lish bootstrap failed:",
				reason,
				"instanceId=",
				ctx.row.id,
			);
			if (reason === "platform_lish_key_unconfigured") {
				return res.status(503).json({
					error:
						"Rescue mode is not available on this platform right now. Your disks are safe — please contact support or try again later.",
					code: "rescue.bootstrap_unavailable",
					rescueActive: false,
					passwordSet: rescuePasswordEnc !== null,
				});
			}
			return res.status(502).json({
				error:
					"The server entered its recovery environment, but the platform couldn't finish preparing it. Your disks are safe. You can try again, or contact support.",
				code: "rescue.bootstrap_failed",
				rescueActive: false,
				passwordSet: rescuePasswordEnc !== null,
			});
		}

		// Both disk password reset and LISH bootstrap succeeded — safe to
		// mark rescue active. sshd is up on the recovery environment with the
		// customer's credential.
		await query(
			`UPDATE vps_instances
			 SET rescue_active = true,
			     rescue_started_at = now(),
			     rescue_password_enc = $2,
			     status = 'offline',
			     updated_at = now()
			 WHERE id = $1`,
			[ctx.row.id, rescuePasswordEnc],
		);

		await logActivity(
			{
				userId: ctx.user.id,
				organizationId: ctx.user.organizationId,
				eventType: "vps.rescue_started",
				entityType: "vps",
				entityId: String(ctx.row.id),
				message: `Started rescue mode on VPS '${ctx.row.label}'`,
				status: "success",
				metadata: {
					instanceId: ctx.row.id,
					deviceSlots: Object.keys(devices),
					passwordSet: rescuePasswordEnc !== null,
				},
				suppressNotification: true,
			},
			req as any,
		);

		res.json({
			success: true,
			rescueActive: true,
			passwordSet: rescuePasswordEnc !== null,
			passwordAppliedToDisk,
		});
	} catch (err: any) {
		const structuredError = handleProviderError(
			err,
			"linode",
			"boot into rescue mode",
		);
		res
			.status(structuredError.statusCode)
			.json({ error: structuredError.message });
	}
});

router.post("/:id/rescue/exit", async (req: Request, res: Response) => {
	try {
		const ctx = await resolveVpsInstance(req, res);
		if (!ctx) return;

		if (!ctx.row.rescue_active) {
			return res.status(409).json({
				error: "This server is not currently in rescue mode.",
				code: "NOT_IN_RESCUE",
			});
		}

		const providerApiToken = await loadProviderApiToken(ctx.row.provider_id);

		try {
			await linodeService.shutdownLinodeInstance(
				ctx.providerInstanceId,
				providerApiToken || undefined,
			);
		} catch (shutdownErr: any) {
			// Linode returns 400 if already offline — acceptable, continue.
			const msg = String(shutdownErr?.message || "").toLowerCase();
			if (!/already|offline|not running|400/.test(msg)) {
				return res.status(502).json({
					error: `Failed to shut down during exit: ${shutdownErr.message}`,
					step: "shutdown",
				});
			}
		}

		try {
			await pollForStatus(
				ctx.providerInstanceId,
				"offline",
				SHUTDOWN_POLL_TIMEOUT_MS,
				providerApiToken,
			);
		} catch (pollErr: any) {
			return res.status(502).json({
				error: `Timed out waiting for shutdown: ${pollErr.message}`,
				step: "shutdown-poll",
			});
		}

		await linodeService.bootLinodeInstance(
			ctx.providerInstanceId,
			providerApiToken || undefined,
		);

		try {
			await pollForStatus(
				ctx.providerInstanceId,
				"running",
				BOOT_POLL_TIMEOUT_MS,
				providerApiToken,
			);
		} catch (pollErr: any) {
			return res.status(502).json({
				error: `Boot issued but server did not reach running state within timeout: ${pollErr.message}`,
				step: "boot-poll",
			});
		}

		await query(
			`UPDATE vps_instances
			 SET rescue_active = false,
			     rescue_started_at = null,
			     rescue_password_enc = null,
			     rescue_ssh_private_key_enc = null,
			     rescue_bootstrap_completed_at = null,
			     rescue_bootstrap_error = null,
			     status = 'running',
			     updated_at = now()
			 WHERE id = $1`,
			[ctx.row.id],
		);

		await logActivity(
			{
				userId: ctx.user.id,
				organizationId: ctx.user.organizationId,
				eventType: "vps.rescue_exited",
				entityType: "vps",
				entityId: String(ctx.row.id),
				message: `Exited rescue mode on VPS '${ctx.row.label}'`,
				status: "success",
				metadata: { instanceId: ctx.row.id },
				suppressNotification: true,
			},
			req as any,
		);

		res.json({ success: true, rescueActive: false });
	} catch (err: any) {
		const structuredError = handleProviderError(
			err,
			"linode",
			"exit rescue mode",
		);
		res
			.status(structuredError.statusCode)
			.json({ error: structuredError.message });
	}
});

export default router;
