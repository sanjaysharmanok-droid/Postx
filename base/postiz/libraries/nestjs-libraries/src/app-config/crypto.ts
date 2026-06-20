// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — AES-256-GCM envelope crypto for the AppConfig table.
// The MASTER_ENCRYPTION_KEY env var is the only secret in env per spec C1.

import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;     // 96-bit nonce, GCM recommendation
const TAG_LEN = 16;    // 128-bit auth tag

let cachedKey: Buffer | null = null;

/**
 * Returns a 32-byte key derived from process.env.MASTER_ENCRYPTION_KEY.
 * Accepts either:
 *   - a base64 string that decodes to exactly 32 bytes (recommended)
 *   - any utf-8 string >= 32 bytes — first 32 bytes used
 *
 * Throws if MASTER_ENCRYPTION_KEY is missing or too short.
 */
export function getMasterKey(): Buffer {
  if (cachedKey) return cachedKey;

  const raw = process.env.MASTER_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error(
      'MASTER_ENCRYPTION_KEY env var is required. Generate with: openssl rand -base64 32'
    );
  }

  // Try base64 first.
  let key: Buffer;
  try {
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length >= 32) {
      key = decoded.subarray(0, 32);
    } else if (Buffer.byteLength(raw, 'utf8') >= 32) {
      key = Buffer.from(raw, 'utf8').subarray(0, 32);
    } else {
      throw new Error('too short');
    }
  } catch {
    if (Buffer.byteLength(raw, 'utf8') < 32) {
      throw new Error(
        'MASTER_ENCRYPTION_KEY must be at least 32 bytes (base64 of 32 random bytes is recommended)'
      );
    }
    key = Buffer.from(raw, 'utf8').subarray(0, 32);
  }

  cachedKey = key;
  return key;
}

/**
 * Encrypts a UTF-8 plaintext.
 * Output format: base64( iv (12B) | ciphertext | authTag (16B) )
 */
export function encryptValue(plaintext: string): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, getMasterKey(), iv);
  const ct = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, ct, tag]).toString('base64');
}

/**
 * Decrypts the format produced by encryptValue.
 * Throws on tampering / wrong key / malformed input.
 */
export function decryptValue(ciphertextB64: string): string {
  const buf = Buffer.from(ciphertextB64, 'base64');
  if (buf.length < IV_LEN + TAG_LEN + 1) {
    throw new Error('ciphertext too short or malformed');
  }
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(buf.length - TAG_LEN);
  const ct = buf.subarray(IV_LEN, buf.length - TAG_LEN);

  const decipher = createDecipheriv(ALGO, getMasterKey(), iv);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString('utf8');
}

/**
 * Builds the safe-display "hint" stored alongside the ciphertext.
 * Shows only the last 4 chars; everything else is bullets.
 *   "sk-1234567890abcd"  → "•••• abcd"
 *   "ab"                 → "••"
 */
export function buildHint(plaintext: string): string {
  if (!plaintext) return '';
  const len = plaintext.length;
  if (len <= 4) return '•'.repeat(len);
  return '•••• ' + plaintext.slice(-4);
}
