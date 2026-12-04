import type { Response } from 'playwright-core';
import { sha256 } from './snapshot-hashes.ts';

export async function servedBytes(url: URL, mime: string, timeout = 110_000) {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return;
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(timeout) });
  if (!response.ok || !response.headers.get('content-type')?.includes(mime)) return;
  return Buffer.from(await response.arrayBuffer());
}

export async function matchesBytes(hash: string | undefined, response?: Response) {
  return !!hash && !!response?.ok() && sha256(await response.body()) === hash;
}
