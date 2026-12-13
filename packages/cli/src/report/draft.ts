import { randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  type ReportDraft,
  type ReportInput,
  type ReportStudioDraftBody,
  reportDraft,
  reportStudioDraftBody,
} from '@buffcore/contracts/workbench';
import { letterEmail } from '../community-home.ts';
import { installId } from '../community-state.ts';
import { sharing } from '../usage.ts';
import { bodyBytes, bodyHash } from './body.ts';
import { cleaner, EMAIL } from './clean.ts';
import { gatherDetails } from './details.ts';
import { stripPng } from './png.ts';

/**
 * The draft (C9): the report as the person will send it, every byte cleaned (`clean.ts`), saved in
 * the product's `.ape/reports/<id>.json` (the product's ignore file leaves `.ape/` out of git).
 * Nothing leaves the computer here. The install ID goes in only while usage sharing is on.
 */

export interface ReportOptions {
  /** `ape`'s config folder (`configHome()` when absent). */
  home?: string;
  /** The person's home folder, cleaned to `~` (`os.homedir()` when absent). */
  userHome?: string;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  /** The studio run that drafts for its sheet: such a draft is sendable only by that run. */
  sheet?: string;
}

export const REPORTS = join('.ape', 'reports');
export const MAX_PICTURE = 2 * 1024 * 1024;

export class ReportRefused extends Error {}

/** A draft's id: letters, digits and dashes only, so it never names a file outside the folder. */
export const reportId = (id: string) => {
  if (!/^[\w-]{1,64}$/.test(id)) throw new ReportRefused('id');
  return id;
};

export const draftFile = (root: string, id: string) => join(root, REPORTS, `${reportId(id)}.json`);

/** A whole PNG of 2 MB at most, rewritten without its metadata, as base64; anything else is refused. */
export function checkedPicture(picture: string | undefined): string | undefined {
  if (!picture) return undefined;
  const bytes = Buffer.from(picture, 'base64');
  const stripped = bytes.length <= MAX_PICTURE ? stripPng(bytes) : null;
  if (!stripped) throw new ReportRefused('picture');
  return stripped.toString('base64');
}

/** Refused when `.ape` or the reports folder is a link: a draft is never read or written through one. */
export function unlinkedReports(root: string): string {
  for (const part of ['.ape', REPORTS]) {
    const path = join(root, part);
    if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new ReportRefused('linked');
  }
  return join(root, REPORTS);
}

function reportsFolder(root: string): string {
  mkdirSync(unlinkedReports(root), { recursive: true });
  return join(root, REPORTS);
}

/** A draft's mark beside it: waiting for the home, refused by it, or drafted for a studio run's sheet. */
export const markFile = (root: string, id: string, kind: 'waiting' | 'refused' | 'sheet') => {
  unlinkedReports(root);
  return `${draftFile(root, id)}.${kind}`;
};

export function readMark(root: string, id: string, kind: 'waiting' | 'refused' | 'sheet') {
  const file = markFile(root, id, kind);
  return existsSync(file) && !lstatSync(file).isSymbolicLink() ? readFileSync(file, 'utf8') : null;
}

export function dropMark(root: string, id: string, kind: 'waiting' | 'refused' | 'sheet') {
  const file = markFile(root, id, kind);
  if (lstatSync(file, { throwIfNoEntry: false })) unlinkSync(file);
}

/** Deletes a draft the person did not send (a closed sheet, or one a newer draft replaced). */
export function discardDraft(root: string, id: string): void {
  unlinkedReports(root);
  const file = draftFile(root, id);
  if (lstatSync(file, { throwIfNoEntry: false })) unlinkSync(file);
  for (const kind of ['waiting', 'refused', 'sheet'] as const) dropMark(root, id, kind);
  const picture = join(root, REPORTS, `${reportId(id)}.png`);
  if (lstatSync(picture, { throwIfNoEntry: false })) unlinkSync(picture);
}

export function readDraft(root: string, id: string): ReportDraft | null {
  unlinkedReports(root);
  const file = draftFile(root, id);
  if (!existsSync(file) || lstatSync(file).isSymbolicLink()) return null;
  // A file that no longer fits a draft (a key no line has, a bad kind) was not written by `ape`.
  const parsed = reportDraft.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) throw new ReportRefused('changed');
  return parsed.data;
}

export function saveDraft(root: string, draft: ReportDraft): void {
  reportsFolder(root);
  const file = draftFile(root, draft.id);
  writeFileSync(`${file}.tmp`, `${JSON.stringify(draft, null, 2)}\n`);
  renameSync(`${file}.tmp`, file);
}

const stamp = (at: Date) => at.toISOString().slice(0, 19).replace(/[T:]/g, '-');

/** Builds, cleans and saves a draft; the studio's page adds what only it knows (`client`). */
export async function buildDraft(
  body: ReportInput | ReportStudioDraftBody,
  root: string,
  options: ReportOptions = {},
): Promise<ReportDraft> {
  const { home, env = process.env, now = () => new Date() } = options;
  const input = reportStudioDraftBody.parse(body);
  const clean = cleaner({ root, home: options.userHome });
  const at = now();
  const id = `${stamp(at)}-${randomBytes(2).toString('hex')}`;
  const raw = await gatherDetails({
    root,
    home,
    env,
    client: input.client,
    lastTurn: input.lastTurn,
    clean,
  });
  const from = input.from && `${input.from.area} ${input.from.code}`;
  const details = [...(from ? [['from', from] as [string, string]] : []), ...raw].map(
    ([key, value]) =>
      // A line the person took out is never saved: blank and marked, it only shrinks the report.
      input.removed.includes(key)
        ? { key, value: '', removed: true }
        : { key, value: key === 'from' ? clean(value) : value, removed: false },
  );
  const draft: ReportDraft = {
    id,
    at: at.toISOString(),
    kind: input.kind,
    what: clean(input.what),
    ...(input.expected !== undefined && { expected: clean(input.expected) }),
    // The person's own address for a reply, typed for this: kept as typed, and only an address.
    ...(input.email?.trim() && { email: letterEmail.parse(input.email.trim()) }),
    ...(input.picture && { picture: checkedPicture(input.picture) }),
    details: details as ReportDraft['details'],
    ...(sharing({ env, home }) && { install: installId(home, at) }),
    file: `${REPORTS.replace(/\\/g, '/')}/${id}.json`,
  };
  if (draft.email && clean(draft.email) !== EMAIL) throw new ReportRefused('email');
  const shown = reportDraft.parse(draft);
  const saved = { ...shown, sha256: bodyHash(bodyBytes(shown, clean)) };
  saveDraft(root, saved);
  if (options.sheet) writeFileSync(markFile(root, id, 'sheet'), options.sheet);
  if (input.replaces && input.replaces !== id) discardDraft(root, input.replaces);
  return saved;
}

/** One of `ReportApi`'s two doors (`types.ts`). */
export const draftReport = (input: ReportInput, root: string) => buildDraft(input, root);
