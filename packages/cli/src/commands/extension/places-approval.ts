import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Approval,
  type ApprovalRule,
  approvalHolds,
  approvalSchema,
  signerNamed,
} from '@buffcore/contracts/approvals';
import { z } from 'zod';
import { ApprovalRefusal, approvalRule, ruleT, signApproval } from '../approval-rules.ts';
import { hostGitSync } from '../safe-git.ts';
import { noteStudioWrite } from '../ui/chat/acp-hold.ts';
import { savePathReason } from '../ui/save-paths.ts';
import { type Grants, readGrants } from './grants.ts';
import { t } from './places-messages.ts';

export interface Place {
  extension: string;
  host: string;
}
export interface HeldPlace extends Place {
  by: string;
  at: string;
  commit: string;
}
export const fingerprint = (place: Place) => `${place.extension}@${place.host}`;
export const placesGit = (root: string, args: string[]) => hostGitSync(root, args).trim();
export function localSigner(root: string): string {
  try {
    return placesGit(root, ['config', '--get', 'user.email']);
  } catch (error) {
    if ((error as { status?: number }).status === 1) return '';
    throw error;
  }
}

const recordSchema = z.strictObject({
  approvals: z.array(
    approvalSchema.refine(
      (a) =>
        a.kind === 'places' &&
        a.signatures.every(
          (s) =>
            s.agent === undefined &&
            /^[a-z][a-z0-9]*@[^@\s]+$/.test(s.fingerprint) &&
            s.fingerprint === a.signatures[0]?.fingerprint,
        ),
    ),
  ),
});

export const parsePlaces = (text?: string) => {
  try {
    return recordSchema.parse(text === undefined ? { approvals: [] } : JSON.parse(text));
  } catch {
    throw new ApprovalRefusal(t('places.record'));
  }
};

/** Parse the entire history before using any entry; corrupt records never become approvals. */
export function readPlaces(root: string): { approvals: Approval[] } {
  const file = join(root, 'plan', 'places.json');
  try {
    if (savePathReason(root, ['plan/places.json'])) throw new ApprovalRefusal(t('places.link'));
    if (!existsSync(file)) return { approvals: [] };
    return parsePlaces(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error instanceof ApprovalRefusal) throw error;
    throw new ApprovalRefusal(t('places.record'));
  }
}

export const declaredPlaces = (grants: Grants): Place[] =>
  Object.entries(grants).flatMap(([extension, grant]) =>
    [...new Set(grant.places ?? [])].map((host) => ({ extension, host })),
  );

function holding(root: string, approvals: Approval[], now: Date): Approval[] {
  if (!approvals.length) return [];
  const rule = approvalRule(root, 'places');
  return approvals.filter(
    (a) => JSON.stringify(a.rule) === JSON.stringify(rule) && approvalHolds(a, now),
  );
}

/** Removed extensions stay in history but have no current places. */
export async function placesHeld(root: string): Promise<HeldPlace[]> {
  const grants = await readGrants(root);
  if (!declaredPlaces(grants).length) {
    readPlaces(root);
    return [];
  }
  const records = holding(root, readPlaces(root).approvals, new Date());
  return declaredPlaces(grants).flatMap((place) => {
    const signed = records.find((a) => a.signatures[0]?.fingerprint === fingerprint(place));
    return signed
      ? signed.signatures
          .filter((s) => !signed.rule || signerNamed(signed.rule, s.by, s.role))
          .map(({ by, at, commit }) => ({ ...place, by, at, commit }))
      : [];
  });
}

export function unapprovedPlaces(
  places: readonly Place[],
  approvals: readonly Approval[],
  rule?: ApprovalRule,
): Place[] {
  const now = new Date();
  const approved = new Set(
    approvals
      .filter((a) => JSON.stringify(a.rule) === JSON.stringify(rule) && approvalHolds(a, now))
      .map((a) => a.signatures[0]?.fingerprint),
  );
  return places.filter((place) => !approved.has(fingerprint(place)));
}

export function placesMissing(root: string, grants: Grants): Place[] {
  const { approvals } = readPlaces(root);
  const declared = declaredPlaces(grants);
  return unapprovedPlaces(
    declared,
    approvals,
    declared.length && approvals.length ? approvalRule(root, 'places') : undefined,
  );
}

/** One action for the terminal and guarded studio door. No input can name an undeclared pair. */
export async function approvePlaces(
  root: string,
  signer: string,
  role?: string,
  wanted?: readonly Place[],
  write = true,
  record = readPlaces(root),
  read = readGrants,
): Promise<{ approvals: Approval[] }> {
  const grants = await read(root);
  const declared = declaredPlaces(grants);
  const chosen = wanted ?? declared;
  for (const place of chosen) {
    if (!declared.some((p) => fingerprint(p) === fingerprint(place)))
      throw new ApprovalRefusal(t('places.unknown', { ...place }));
  }
  if (!chosen.length) return record;
  const rule = approvalRule(root, 'places');
  const commit = placesGit(root, ['rev-parse', '--verify', 'HEAD']);
  if (signPlaces(record, chosen, { signer, role, commit, rule }) && write)
    writePlaces(root, record);
  return record;
}

/** Add the same person signature to each selected pair, using the caller's resolved rule and commit. */
export function signPlaces(
  record: { approvals: Approval[] },
  places: readonly Place[],
  {
    signer,
    role,
    commit,
    rule,
  }: {
    signer: string;
    role?: string;
    commit: string;
    rule?: ApprovalRule;
  },
): boolean {
  const by = signer.trim();
  if (!by) throw new ApprovalRefusal(t('places.identity'));
  if (rule && !signerNamed(rule, by, role)) throw new ApprovalRefusal(ruleT('approvals.signer'));
  const now = new Date();
  let changed = false;
  for (const place of places)
    changed = addSignature(record.approvals, place, by, role, commit, rule, now) || changed;
  return changed;
}

/** The guarded studio supplies the authority's validated record, in the same history. */
export function withPlacesApproval(
  root: string,
  approval: Approval,
  record = readPlaces(root),
): { approvals: Approval[] } {
  const parsed = recordSchema.parse({ approvals: [approval] }).approvals[0];
  if (!parsed) throw new ApprovalRefusal(t('places.record'));
  const index = record.approvals.findLastIndex(
    (a) =>
      a.signatures[0]?.fingerprint === parsed.signatures[0]?.fingerprint &&
      JSON.stringify(a.rule) === JSON.stringify(parsed.rule),
  );
  const previous = record.approvals[index];
  if (previous && approvalHolds(previous, new Date())) return record;
  if (!previous) {
    record.approvals.push(parsed);
    return record;
  }
  // Counted signatures stay exactly as signed; only people not yet counted are added.
  const counted = (by: string) =>
    previous.signatures.some((s) => s.by.trim().toLowerCase() === by.trim().toLowerCase());
  const added = parsed.signatures.filter((p) => !counted(p.by));
  if (!added.length) throw new ApprovalRefusal(t('places.waiting'));
  record.approvals[index] = { ...previous, signatures: [...previous.signatures, ...added] };
  return record;
}

export const placesText = (record: { approvals: Approval[] }) =>
  `${JSON.stringify(recordSchema.parse(record), null, 2)}\n`;

function addSignature(
  approvals: Approval[],
  place: Place,
  by: string,
  role: string | undefined,
  commit: string,
  rule: ApprovalRule | undefined,
  now: Date,
): boolean {
  const id = fingerprint(place);
  const previous = approvals.findLast(
    (a) => a.signatures[0]?.fingerprint === id && JSON.stringify(a.rule) === JSON.stringify(rule),
  );
  if (previous && approvalHolds(previous, now)) return false;
  // The pair is the artifact; each signature's commit records when that person approved it.
  if (previous?.signatures.some((s) => s.by.toLowerCase() === by.toLowerCase())) return false;
  const signed = signApproval(
    previous,
    'places',
    {
      by,
      at: now.toISOString(),
      commit,
      fingerprint: id,
      ...(role ? { role } : {}),
    },
    rule,
  );
  if (previous) approvals[approvals.indexOf(previous)] = signed;
  else approvals.push(signed);
  return true;
}

function writePlaces(root: string, record: { approvals: Approval[] }): void {
  const file = join(root, 'plan', 'places.json');
  mkdirSync(join(root, 'plan'), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    const text = placesText(record);
    writeFileSync(temporary, text);
    noteStudioWrite(file, text);
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}
