import { privacyExportReady } from '@buffcore/emails';
import type { Ctx, PrivacyExport } from '@buffcore/server';
import { createStorage, type Storage } from '@buffcore/storage';
import { strToU8, type Zippable, zipSync } from 'fflate';
import { privacySettings } from './config.ts';
import { PrivacyRequest } from './entities.ts';
import { exportRecipients, privacyLink, tell } from './mail.ts';
import { exportPeople } from './people.ts';
import { onExportAccount } from './points.ts';

/**
 * A path inside the ZIP: folders and a file name of letters, digits, `_`, `-` and `.`, none
 * starting with a dot, so no `..` and nothing that unpacks outside the folder it is opened in.
 */
const SAFE_PATH = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/;

const DAY_MS = 86_400_000;

/** Where an export's ZIP is stored. */
export const exportKey = (requestId: string) => `privacy/exports/${requestId}.zip`;

/**
 * One ZIP of every module's part: its JSON files (compressed) and its stored files (kept as they
 * are; uploads are compressed already). A path two modules both give, an unsafe path or a stored
 * file that is missing fails the export: it is complete or it isn't made.
 */
export async function buildZip(
  storage: Storage,
  parts: readonly PrivacyExport[],
): Promise<Uint8Array> {
  const files: Zippable = {};
  const add = (path: string, data: Uint8Array, level: 0 | 6) => {
    if (!SAFE_PATH.test(path) || path.length > 200) throw new Error(`Unsafe export path "${path}"`);
    if (path in files) throw new Error(`Two modules export "${path}"`);
    files[path] = [data, { level }];
  };
  for (const part of parts) {
    for (const [path, value] of Object.entries(part.json ?? {})) {
      add(path, strToU8(JSON.stringify(value, null, 2)), 6);
    }
    for (const [path, key] of Object.entries(part.files ?? {})) {
      const stream = await storage.get(key);
      if (!stream) throw new Error(`The stored file for "${path}" is missing`);
      add(path, new Uint8Array(await new Response(stream).arrayBuffer()), 0);
    }
  }
  return zipSync(files);
}

/**
 * The export job: ask every module for its part of the account, zip it into private storage,
 * mark the request ready until its days end, and tell the account's Owners. A failure marks it
 * failed (they can ask again) and reaches Operations › Errors. An account deleted meanwhile keeps
 * no file. Its writes commit as it goes, on an entity manager of its own, so the failed mark stays
 * though the job fails; a second run finds the request no longer waiting.
 */
export async function runExport(payload: unknown, job: Ctx): Promise<void> {
  const ctx: Ctx = { ...job, em: job.em.fork() };
  const { requestId } = payload as { requestId: string };
  const row = await ctx.em.findOne(PrivacyRequest, {
    id: requestId,
    type: 'export',
    status: 'waiting',
  });
  if (!row) return;
  const days = privacySettings(ctx.app).retention.exports;
  if (!(await store(ctx, row.id, row.accountId, days))) return;
  const recipients = await exportRecipients(ctx.em, ctx.app, row.accountId);
  await tell(ctx.app, privacyExportReady, { link: privacyLink(ctx.app), days }, recipients);
}

/** Zip the account's parts into storage and mark the request ready; false if it went meanwhile. */
async function store(ctx: Ctx, requestId: string, accountId: string, days: number) {
  const storage = createStorage(ctx.app.env);
  const key = exportKey(requestId);
  const now = new Date();
  const waiting = { id: requestId, status: 'waiting' as const };
  try {
    const parts = await onExportAccount.call(ctx.app, ctx, await exportPeople(ctx, accountId));
    await storage.put(key, await buildZip(storage, parts), { type: 'application/zip' });
    const expiresAt = new Date(now.getTime() + days * DAY_MS);
    const ready = { status: 'ready' as const, fileKey: key, expiresAt, endedAt: now };
    if (await ctx.em.nativeUpdate(PrivacyRequest, waiting, ready)) return true;
    // Deleted with its account while it was being made: keep no file.
    await storage.remove(key);
    return false;
  } catch (error) {
    await storage.remove(key).catch(() => undefined);
    await ctx.em.nativeUpdate(PrivacyRequest, waiting, { status: 'failed', endedAt: now });
    throw error;
  }
}
