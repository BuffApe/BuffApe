import { readFileSync, writeFileSync } from 'node:fs';
import type { ReportDraft, ReportResult } from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { communityHome } from '../community-home.ts';
import { readState } from '../community-state.ts';
import { sharing, track } from '../usage.ts';
import { bodyBytes, bodyHash } from './body.ts';
import { cleaner } from './clean.ts';
import {
  discardDraft,
  dropMark,
  markFile,
  type ReportOptions,
  ReportRefused,
  readDraft,
  readMark,
  reportId,
  saveDraft,
} from './draft.ts';
import { forgetWaiting, rememberWaiting, waitingIds } from './waiting.ts';

/**
 * The send (C9): `POST <home>/api/report` (contract 5) with a draft the person saw, by its id. Only
 * this computer's `ape` sends, never the studio's page. A line the person removed is never in the
 * body. Offline or any failure leaves the draft in `.ape/reports/` with a `.waiting` mark; the
 * studio tries each once when it starts again. Sent, the draft is deleted.
 */

const cli = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  bugs?: { url?: string } | string;
};
const reply = z.object({ number: z.string().min(1).max(40) });
const MAX_ISSUE_BODY = 6000;
const PRIVATE_LINES = new Set(['turn', 'log', 'usage']);

/** The issues page from the CLI package's `bugs` field, or null. */
export function bugsUrl(): string | null {
  const url = typeof cli.bugs === 'string' ? cli.bugs : cli.bugs?.url;
  return url && /^https:\/\//.test(url) ? url.replace(/\/+$/, '') : null;
}

/** The repository's Discussions page, where an idea goes. */
export const discussionsUrl = () => bugsUrl()?.replace(/\/issues$/, '/discussions') ?? null;

/** A new issue filled in from the sent report, without the picture (the person can add it). */
export function githubUrl(draft: ReportDraft, number: string): string | null {
  const issues = bugsUrl();
  if (!issues) return null;
  const body = [
    draft.kind,
    draft.what,
    draft.expected ?? '',
    // Public: never the last turn, the log or the usage events.
    ...draft.details
      .filter((d) => !d.removed && !PRIVATE_LINES.has(d.key))
      .map(({ key, value }) => `${key}: ${value}`),
    number,
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, MAX_ISSUE_BODY);
  const title = draft.what.split('\n')[0]?.slice(0, 80) ?? number;
  return `${issues}/new?${new URLSearchParams({ title, body })}`;
}

/** Takes lines out of a saved draft: blanked and marked; a removed line never comes back. */
export function removeDetails(
  id: string,
  keys: readonly string[],
  root: string,
  options: ReportOptions = {},
): ReportDraft {
  const draft = readDraft(root, id);
  if (!draft) throw new ReportRefused('missing');
  // Only from the draft the person saw: a file changed since is refused, not re-hashed.
  const clean = cleaner({ root, home: options.userHome });
  if (!draft.sha256 || bodyHash(bodyBytes(draft, clean)) !== draft.sha256)
    throw new ReportRefused('changed');
  const known = new Set<string>(draft.details.map((d) => d.key));
  if (keys.some((key) => !known.has(key))) throw new ReportRefused('detail');
  const details = draft.details.map((d) =>
    d.removed || (keys as readonly string[]).includes(d.key)
      ? { key: d.key, value: '', removed: true }
      : d,
  );
  // The person shrank what they saw: the shown body, and its hash, are the smaller one now.
  const shrunk = { ...draft, details };
  const next = { ...shrunk, sha256: bodyHash(bodyBytes(shrunk, clean)) };
  saveDraft(root, next);
  return next;
}

/** Sends a saved draft; answers `waiting` (the file stays) when the home is off or didn't take it. */
export async function sendSaved(
  id: string,
  root: string,
  options: ReportOptions = {},
): Promise<ReportResult> {
  const { env = process.env, fetch = globalThis.fetch } = options;
  const draft = readDraft(root, reportId(id));
  if (!draft) throw new ReportRefused('missing');
  // An idea goes to the repository's Discussions, by the person's own hand.
  if (draft.kind === 'idea') throw new ReportRefused('idea');
  // A sheet's draft goes only from the studio run that drafted it (the person saw it there).
  const run = readMark(root, id, 'sheet');
  if (run !== null && run !== options.sheet) throw new ReportRefused('sheet');
  // Built once from the saved file, every string cleaned again: these bytes are hashed and POSTed.
  const bytes = bodyBytes(draft, cleaner({ root, home: options.userHome }));
  if (!draft.sha256 || bodyHash(bytes) !== draft.sha256) throw new ReportRefused('changed');
  // Sharing now must match sharing when drafted (this computer's ID, no reset or forget since).
  const current = readState(options.home).install;
  const shared = sharing({ env, home: options.home }) && !!current;
  if (shared !== !!draft.install || (draft.install && draft.install.id !== current?.id))
    throw new ReportRefused('changed');
  const site = communityHome(env);
  if (!site) return { state: 'waiting', file: draft.file, why: 'off' };
  let status = 0;
  let number = '';
  try {
    const res = await fetch(`${site}/api/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: bytes,
      signal: AbortSignal.timeout(10_000),
    });
    status = res.status;
    // Taken with an unreadable answer is still taken: no number, and never sent again.
    if (status === 201)
      number = await res.json().then(
        (b) => reply.parse(b).number,
        () => '',
      );
  } catch {}
  if (status === 201) {
    discardDraft(root, id);
    forgetWaiting(root, id, options.home);
    track('community_action', { action: 'report' }, { env, home: options.home });
    return { state: 'sent', number, githubUrl: githubUrl(draft, number) };
  }
  // The home said no (not "slow down", not its own failure): kept, marked, never retried.
  if (status >= 400 && status < 500 && status !== 429) {
    writeFileSync(markFile(root, id, 'refused'), '');
    for (const kind of ['waiting', 'sheet'] as const) dropMark(root, id, kind);
    forgetWaiting(root, id, options.home);
    return { state: 'waiting', file: draft.file, why: 'refused' };
  }
  // Sent by the person and kept: tried again on the studio's next start, from any run.
  writeFileSync(markFile(root, id, 'waiting'), '');
  dropMark(root, id, 'sheet');
  rememberWaiting(root, id, options.home);
  return { state: 'waiting', file: draft.file, why: status === 0 ? 'offline' : 'failed' };
}

/** One of `ReportApi`'s two doors (`types.ts`). */
export const sendReport = (id: string, root: string) => sendSaved(id, root);

/**
 * On the studio's start: each report this person's `ape` recorded as waiting goes once, in the
 * background; never a loop. A pair merely found in `.ape/reports/` (planted by anyone) never goes.
 */
export async function retryWaiting(root: string, options: ReportOptions = {}): Promise<void> {
  for (const id of waitingIds(root, options.home)) {
    if (readMark(root, id, 'waiting') === null) {
      forgetWaiting(root, id, options.home);
      continue;
    }
    await sendSaved(id, root, options).catch(() => undefined);
  }
}
