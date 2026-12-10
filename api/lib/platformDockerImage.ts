/**
 * Docker image reference / id validation shared by the control plane and agent.
 * Rejects whitespace and shell metacharacters so refs are safe as spawn() argv.
 */

const SHELL_UNSAFE = /[\s;&|`$<>(){}[\]\\'"!*?~]/;

/** name:tag, registry/path:tag, optional @sha256 digest. */
const IMAGE_REF =
  /^(?:(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*(?::[0-9]{2,5})?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[A-Za-z0-9_][A-Za-z0-9._-]{0,127})?(?:@sha256:[a-fA-F0-9]{64})?)$/;

const IMAGE_ID = /^(?:sha256:)?[a-fA-F0-9]{12,64}$/;

export function isSafeDockerImageRef(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const ref = raw.trim();
  if (ref !== raw || ref.length < 1 || ref.length > 255) return false;
  if (SHELL_UNSAFE.test(ref)) return false;
  return IMAGE_REF.test(ref);
}

/** Pull refs plus short/long image IDs from `docker images`. */
export function isSafeDockerImageTarget(raw: unknown): raw is string {
  if (isSafeDockerImageRef(raw)) return true;
  if (typeof raw !== 'string') return false;
  const id = raw.trim();
  if (id !== raw || id.length < 12 || id.length > 80) return false;
  if (SHELL_UNSAFE.test(id)) return false;
  return IMAGE_ID.test(id);
}
