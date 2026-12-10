/**
 * Per-rescue / App Platform ed25519 keypair generation.
 *
 * When a customer enters rescue mode without a password, the platform generates
 * a fresh ed25519 keypair, stores the encrypted private key in
 * `vps_instances.rescue_ssh_private_key_enc`, and injects the public key into
 * the recovery environment's `authorized_keys` via LISH-via-SSH. App Platform
 * provision uses the same helper and stores the private key on
 * `configuration.auth.private_key_enc`. The SSH bridge later decrypts it and
 * passes it to `ssh2.Client.connect({ privateKey })`.
 *
 * ssh2 1.17 cannot parse PKCS#8 ed25519 (`BEGIN PRIVATE KEY`). It requires
 * OpenSSH (`BEGIN OPENSSH PRIVATE KEY`). Node crypto has no `type: 'openssh'`
 * export, so we serialize openssh-key-v1 ourselves. `toSsh2PrivateKey` also
 * converts already-stored PKCS#8 blobs at connect time.
 */

import crypto from "crypto";

export interface RescueKeypair {
  publicKeyOpenSsh: string;
  privateKeyPem: string;
}

function encodeLength(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n, 0);
  return b;
}

function sshString(payload: Buffer | string): Buffer {
  const buf = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
  return Buffer.concat([encodeLength(buf.length), buf]);
}

function spkiRawEd25519(spkiDer: Buffer): Buffer {
  if (spkiDer.length < 32) {
    throw new Error("ed25519 SPKI DER too short");
  }
  return spkiDer.subarray(spkiDer.length - 32);
}

function ed25519SeedFromPkcs8(der: Buffer): Buffer {
  // RFC 8410: PrivateKeyInfo.privateKey is OCTET STRING wrapping
  // CurvePrivateKey OCTET STRING (32-byte seed) -- `04 22 04 20 <seed>`.
  for (let i = 0; i + 36 <= der.length; i++) {
    if (
      der[i] === 0x04 &&
      der[i + 1] === 0x22 &&
      der[i + 2] === 0x04 &&
      der[i + 3] === 0x20
    ) {
      return der.subarray(i + 4, i + 36);
    }
  }
  if (der.length >= 32) return der.subarray(der.length - 32);
  throw new Error("ed25519 PKCS#8 seed not found");
}

function publicKeyOpenSshFromRaw(rawKey: Buffer): string {
  const wire = Buffer.concat([
    encodeLength(11),
    Buffer.from("ssh-ed25519", "utf8"),
    encodeLength(32),
    rawKey,
  ]);
  return `ssh-ed25519 ${wire.toString("base64")}`;
}

function encodeOpenSshEd25519PrivateKey(seed: Buffer, pub: Buffer): string {
  if (seed.length !== 32 || pub.length !== 32) {
    throw new Error("ed25519 seed and public key must be 32 bytes");
  }
  const pubBlob = Buffer.concat([
    encodeLength(11),
    Buffer.from("ssh-ed25519", "utf8"),
    encodeLength(32),
    pub,
  ]);
  const check = crypto.randomBytes(4);
  const priv64 = Buffer.concat([seed, pub]);
  let secret = Buffer.concat([
    check,
    check,
    sshString("ssh-ed25519"),
    sshString(pub),
    sshString(priv64),
    sshString(""),
  ]);
  const padLen = (8 - (secret.length % 8)) % 8;
  if (padLen > 0) {
    const pad = Buffer.alloc(padLen);
    for (let i = 0; i < padLen; i++) pad[i] = i + 1;
    secret = Buffer.concat([secret, pad]);
  }
  const body = Buffer.concat([
    Buffer.from("openssh-key-v1\0", "utf8"),
    sshString("none"),
    sshString("none"),
    sshString(""),
    encodeLength(1),
    sshString(pubBlob),
    sshString(secret),
  ]);
  const b64 = body.toString("base64").replace(/(.{70})/g, "$1\n").replace(/\n$/, "");
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${b64}\n-----END OPENSSH PRIVATE KEY-----\n`;
}

function ed25519OpenSshFromKeyObject(keyObj: crypto.KeyObject): string {
  const pkcs8Der = keyObj.export({ type: "pkcs8", format: "der" }) as Buffer;
  const seed = ed25519SeedFromPkcs8(pkcs8Der);
  const pubDer = crypto.createPublicKey(keyObj).export({ type: "spki", format: "der" }) as Buffer;
  const pub = spkiRawEd25519(pubDer);
  return encodeOpenSshEd25519PrivateKey(seed, pub);
}

/**
 * Return a private-key blob ssh2 1.17 can parse. OpenSSH PEM is returned as-is.
 * PKCS#8 ed25519 is rewritten to openssh-key-v1. Other PEMs pass through.
 */
export function toSsh2PrivateKey(pem: string): string {
  const trimmed = String(pem || "").trim();
  if (!trimmed) throw new Error("empty private key");
  if (trimmed.includes("BEGIN OPENSSH PRIVATE KEY")) {
    return trimmed.endsWith("\n") ? trimmed : `${trimmed}\n`;
  }
  let keyObj: crypto.KeyObject;
  try {
    keyObj = crypto.createPrivateKey(trimmed);
  } catch {
    return trimmed.endsWith("\n") ? trimmed : `${trimmed}\n`;
  }
  if (keyObj.asymmetricKeyType === "ed25519") {
    return ed25519OpenSshFromKeyObject(keyObj);
  }
  return trimmed.endsWith("\n") ? trimmed : `${trimmed}\n`;
}

export function generateRescueKeypair(): RescueKeypair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const spkiBody = publicKey
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");
  const der = Buffer.from(spkiBody, "base64");
  const rawKey = spkiRawEd25519(der);
  const publicKeyOpenSsh = publicKeyOpenSshFromRaw(rawKey);
  const privateKeyPem = toSsh2PrivateKey(privateKey);

  return { publicKeyOpenSsh, privateKeyPem };
}
