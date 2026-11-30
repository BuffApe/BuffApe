import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { type Platform, Type } from '@mikro-orm/core';

/**
 * Secret fields (OAuth tokens, webhook secrets, connection credentials) are encrypted at rest
 * with AES-256-GCM, using APE_ENCRYPTION_KEY. Credentials BuffCore only checks are hashed instead.
 */
let key: Buffer | undefined;

export function setEncryptionKey(base64Key: string): void {
  const next = Buffer.from(base64Key, 'base64');
  if (next.length !== 32) throw new Error('APE_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
  key = next;
}

function currentKey(): Buffer {
  if (!key) throw new Error('Encryption key not set: call setEncryptionKey() at startup');
  return key;
}

/** `v1.<iv>.<tag>.<ciphertext>`, all base64url. */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', currentKey(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.');
}

export function decrypt(sealed: string): string {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || data === undefined)
    throw new Error('Not an encrypted value');
  const decipher = createDecipheriv('aes-256-gcm', currentKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

/** A column type that stores text encrypted: `p.type(EncryptedText)`. */
export class EncryptedText extends Type<string | null, string | null> {
  override convertToDatabaseValue(value: string | null): string | null {
    return value === null || value === undefined ? null : encrypt(value);
  }

  override convertToJSValue(value: string | null): string | null {
    return value === null || value === undefined ? null : decrypt(value);
  }

  override getColumnType(_prop: unknown, _platform: Platform): string {
    return 'text';
  }
}
