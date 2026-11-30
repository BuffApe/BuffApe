import { getPasswordLeaks } from '@buffcore/contracts/identity';
import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { Client } from './client.ts';

/**
 * Whether a new password has shown up in known leaks, by k-anonymity: only the first 5 characters
 * of its SHA-1 go to the API (`GET /v1/sign-in/leaks/:prefix`), and the rest is matched here, so
 * the password stays on the device. Any failure answers false: the check never stops anyone (the
 * server still refuses a leaked one when the product's mode is `refuse`).
 */
export async function isPasswordLeaked(client: Client, password: string): Promise<boolean> {
  try {
    const hash = bytesToHex(sha1(new TextEncoder().encode(password))).toUpperCase();
    const { suffixes } = await client.call(getPasswordLeaks, {
      params: { prefix: hash.slice(0, 5) },
    });
    return suffixes.includes(hash.slice(5));
  } catch {
    return false;
  }
}
