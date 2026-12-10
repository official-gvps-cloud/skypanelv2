import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { utils } from 'ssh2';
import { generateRescueKeypair, toSsh2PrivateKey } from '../../api/lib/rescueKey.js';

function parseSsh2Key(pem: string) {
  const parsed = utils.parseKey(pem);
  return Array.isArray(parsed) ? parsed[0] : parsed;
}

describe('generateRescueKeypair', () => {
  it('stores an OpenSSH private key ssh2 can parse', () => {
    const kp = generateRescueKeypair();
    expect(kp.privateKeyPem).toContain('BEGIN OPENSSH PRIVATE KEY');
    expect(kp.publicKeyOpenSsh.startsWith('ssh-ed25519 ')).toBe(true);
    const parsed = parseSsh2Key(kp.privateKeyPem);
    expect(parsed).not.toBeInstanceOf(Error);
    expect((parsed as { type: string }).type).toBe('ssh-ed25519');
  });
});

describe('toSsh2PrivateKey', () => {
  it('rewrites Node PKCS#8 ed25519 into OpenSSH that ssh2 can parse', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    expect(privateKey).toContain('BEGIN PRIVATE KEY');
    expect(privateKey).not.toContain('BEGIN OPENSSH PRIVATE KEY');

    const converted = toSsh2PrivateKey(privateKey);
    expect(converted).toContain('BEGIN OPENSSH PRIVATE KEY');
    const parsed = parseSsh2Key(converted);
    expect(parsed).not.toBeInstanceOf(Error);
    expect((parsed as { type: string }).type).toBe('ssh-ed25519');

    const spkiBody = publicKey
      .replace(/-----BEGIN PUBLIC KEY-----/g, '')
      .replace(/-----END PUBLIC KEY-----/g, '')
      .replace(/\s+/g, '');
    const rawPub = Buffer.from(spkiBody, 'base64').subarray(-32);
    const parsedPub = (parsed as { getPublicSSH: () => Buffer }).getPublicSSH();
    // ssh2 public blob is: string "ssh-ed25519" + string 32-byte key
    expect(parsedPub.subarray(-32).equals(rawPub)).toBe(true);
  });

  it('leaves an already-OpenSSH key unchanged', () => {
    const kp = generateRescueKeypair();
    expect(toSsh2PrivateKey(kp.privateKeyPem.trim())).toBe(kp.privateKeyPem);
  });
});
