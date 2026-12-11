import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  type Approval,
  approvalHolds,
  type PrototypeVersion,
  type PrototypeVersions,
  prototypeVersionsSchema,
  type Signature,
} from '@buffcore/contracts/approvals';
import {
  approvalRule,
  ruleT,
  signApproval,
  ApprovalRefusal as VersionRefusal,
} from '../approval-rules.ts';
import { readChanges } from '../change-file.ts';
import { noteStudioWrite } from '../ui/chat/acp-hold.ts';
import { openP0Refusal } from './critique-gate.ts';
import { t } from './messages.ts';
import { MilestoneVersionsPending, requireLegacyChange } from './milestone-key.ts';
import { approvedIn, pickVersion } from './pick-version.ts';
import { appendVersion, isWhy, recordText, requireCleanCheckout } from './record-checkout.ts';
import { refuseUnsavedVersion, requireSavedLook, requireSavedSnapshot } from './record-look.ts';
import { reopenT } from './reopen-messages.ts';
import { git } from './report.ts';
import { requireReviewProof, snapshotSource } from './review-snapshot.ts';
import { meetsFloor } from './snapshot-matrix.ts';
import { requireReusedScenes } from './snapshot-reuse.ts';
import { requireFinishedReport } from './snapshot-trust.ts';
import { personHeld, signNewest } from './supersede.ts';
import { versionSnapshot } from './version-snapshot.ts';

/** A valid request the repository's record refuses (exit 1, rather than unable to run). */
export { approvedIn, pickVersion, VersionRefusal, versionSnapshot };

const recordPath = (root: string, change: string) => {
  if (!/^C-\d{3,}$/.test(change)) throw new VersionRefusal(t('prototype.unknown', { change }));
  requireLegacyChange(root, change);
  return join(root, 'prototype', 'versions', `${change}.json`);
};

export function readVersions(root: string, change: string): PrototypeVersions {
  const path = recordPath(root, change);
  if (!existsSync(path)) return { change, versions: [] };
  const record = prototypeVersionsSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  if (record.change !== change) throw new Error(t('prototype.record', { change }));
  return record;
}

/** A record as it is read out (the studio, `--json`, MCP): its approval only once it holds. */
export function heldOnly(record: PrototypeVersions, now = new Date()): PrototypeVersions {
  const { approved, ...rest } = record;
  return approved && !approvalHolds(approved.approval, now) ? rest : record;
}

export type VersionRow = PrototypeVersions & { approvalRefusal?: string };
export function listVersions(root: string, change?: string): VersionRow[] {
  if (change) return [readVersions(root, change)];
  const dir = join(root, 'prototype', 'versions');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^C-\d{3,}\.json$/.test(name))
    .sort()
    .map((name) => {
      const id = name.slice(0, -5);
      try {
        return readVersions(root, id);
      } catch (error) {
        if (!(error instanceof MilestoneVersionsPending)) throw error;
        return { change: id, versions: [], approvalRefusal: error.message };
      }
    });
}

/** Replace whole validated records; a crashed write cannot lock out the next person's write. */
function save(root: string, records: readonly PrototypeVersions[]): void {
  const files = records.map((record) => {
    const path = recordPath(root, record.change);
    return { path, temporary: `${path}.${randomUUID()}.tmp`, text: recordText(record) };
  });
  try {
    mkdirSync(join(root, 'prototype', 'versions'), { recursive: true });
    // Every file is written beside its record first, so a full disk replaces none of them.
    for (const file of files) writeFileSync(file.temporary, file.text);
    for (const file of files) {
      noteStudioWrite(file.path, file.text);
      renameSync(file.temporary, file.path);
    }
  } finally {
    for (const file of files) if (existsSync(file.temporary)) unlinkSync(file.temporary);
  }
}

function update(
  root: string,
  change: string,
  edit: (record: PrototypeVersions) => void,
  write = true,
): PrototypeVersions {
  const record = readVersions(root, change);
  edit(record);
  prototypeVersionsSchema.parse(record);
  if (write) save(root, [record]);
  return record;
}

/** Every named change is checked before anything is derived or written; the sentence names it. */
async function requireRecordable(root: string, changes: readonly string[]): Promise<Set<string>> {
  // One change keeps its order of refusals: its path is judged before the plan is read.
  const [first] = changes;
  if (changes.length === 1) recordPath(root, first as string);
  const known = new Set((await readChanges(root)).changes.map((entry) => entry.id));
  for (const [index, change] of changes.entries()) {
    if (changes.indexOf(change) !== index)
      throw new VersionRefusal(t('prototype.duplicateChange', { change }));
    if (!known.has(change)) throw new VersionRefusal(t('prototype.unknown', { change }));
    namedRefusal(changes, change, () => recordPath(root, change));
    // One change alone reads its record at the write, after the checkout's own refusals.
    if (changes.length === 1) continue;
    try {
      readVersions(root, change);
    } catch {
      throw new VersionRefusal(t('prototype.unreadableRecord', { change }));
    }
  }
  return known;
}

/** Among several changes, a refusal says which one it is about. */
function namedRefusal(changes: readonly string[], change: string, check: () => void): void {
  try {
    check();
  } catch (error) {
    if (changes.length === 1 || !(error instanceof Error)) throw error;
    throw new VersionRefusal(t('prototype.changeRefused', { change, reason: error.message }));
  }
}

/** What the commit's snapshot proves, the same for every change recorded from it. */
async function provenSnapshot(root: string) {
  let saved: ReturnType<typeof versionSnapshot>;
  try {
    saved = versionSnapshot(root, git(root, ['rev-parse', 'HEAD']));
  } catch (error) {
    if (error instanceof Error && error.message.includes('holds no snapshot'))
      throw new VersionRefusal(error.message);
    throw error;
  }
  const commit = snapshotSource(root, saved.report);
  requireFinishedReport(saved.report, saved.snapshot);
  if (!meetsFloor(saved.report)) throw new VersionRefusal(t('prototype.belowFloor'));
  requireSavedSnapshot(saved.report);
  requireReusedScenes(root, saved.report, true);
  await requireSavedLook(root, commit, saved.report, saved.model);
  return { commit, fingerprints: saved.fingerprints };
}

export interface RecordOptions {
  now?: Date;
  write?: boolean;
  /** Other changes' records of this same snapshot may wait uncommitted. */
  standing?: boolean;
}

/**
 * Record each named change's full snapshot source, after proving once that it still describes the
 * checkout. All or nothing: nothing is written unless every change is accepted.
 */
export async function recordVersions(
  root: string,
  changes: readonly string[],
  why: string,
  { now = new Date(), write = true, standing = false }: RecordOptions = {},
): Promise<PrototypeVersions[]> {
  const known = await requireRecordable(root, changes);
  if (!isWhy(why)) throw new VersionRefusal(t('prototype.why'));
  requireCleanCheckout(root, standing ? { recording: changes, known } : undefined);
  // The critique on file, in the clean checkout: an open P0 holds every change back.
  const p0 = openP0Refusal(root);
  if (p0) throw new VersionRefusal(p0);
  const { commit, fingerprints } = await provenSnapshot(root);
  for (const change of changes)
    namedRefusal(changes, change, () => requireReviewProof(root, change, commit, fingerprints));
  const entry = { commit, ...fingerprints, why: why.trim(), at: now.toISOString() };
  const records = changes.map((change) =>
    update(root, change, (record) => appendVersion(record, entry), false),
  );
  if (write) save(root, records);
  return records;
}

/** The command's door. The studio's own run (it hands a review proof) lets nothing wait. */
export const recordFromCommand = (root: string, changes: readonly string[], why: string) =>
  recordVersions(root, changes, why, {
    standing: process.env.APE_PROTOTYPE_REVIEW_PROOF === undefined,
  });

/** The studio's doors record one change, over a checkout with nothing waiting. */
export async function recordVersion(
  root: string,
  change: string,
  why: string,
  now = new Date(),
  write = true,
): Promise<PrototypeVersions> {
  const [record] = await recordVersions(root, [change], why, { now, write });
  return record as PrototypeVersions;
}

/** One shared write for the person's terminal and the workbench's approval button. */
export function approveVersion(
  root: string,
  change: string,
  version: number | undefined,
  by: string,
  now: Date,
  role?: string,
  agent?: string,
  write = true,
  ai?: Signature['ai'],
): PrototypeVersions {
  return update(
    root,
    change,
    (record) => {
      if (record.approved && !personHeld(record.approved.approval)) delete record.approved;
      // Every signature, a first approval's or a newer version's beside a held one, is refused
      // before it is written when the version's snapshot was dirty or unflagged.
      const sign = (previous: Approval | undefined, chosen: PrototypeVersion) => {
        if (!by.trim()) throw new Error(t('prototype.identity'));
        refuseUnsavedVersion(root, () => versionSnapshot(root, chosen.commit, chosen).report);
        const fingerprint = `${chosen.report}:${chosen.data}:${chosen.design}`;
        return signApproval(
          previous,
          'prototype',
          {
            by: by.trim(),
            at: now.toISOString(),
            commit: chosen.commit,
            fingerprint,
            ...(role ? { role } : {}),
            ...(agent === undefined ? {} : { agent }),
            // An AI approval (S4) always names its agent; a person's never carries `ai`.
            ...(ai && agent !== undefined ? { ai } : {}),
          },
          approvalRule(root, 'prototype'),
        );
      };
      // A held approval stays in force while the newest version gathers its own signatures.
      if (record.approved && approvalHolds(record.approved.approval, now))
        return signNewest(record, version, agent, now, sign);
      const chosen = pickVersion(record, version ?? record.approved?.version);
      if (record.approved && record.approved.version !== chosen.version)
        throw new VersionRefusal(ruleT('approvals.artifact'));
      record.approved = {
        version: chosen.version,
        approval: sign(record.approved?.approval, chosen),
      };
    },
    write,
  );
}

export const approvedVersion = (root: string, change: string, now = new Date()) =>
  approvedIn(readVersions(root, change), change, now);

/** A person reopens an AI approval (S4), at any level: it moves to `superseded`; the version waits. */
export function reopenVersion(
  root: string,
  change: string,
  by: string,
  now: Date,
  write = true,
): PrototypeVersions {
  return update(
    root,
    change,
    (record) => {
      const held = record.approved;
      if (!held?.approval.signatures.some((s) => s.ai))
        throw new VersionRefusal(reopenT('reopen.none', { change }));
      if (!by.trim()) throw new VersionRefusal(t('prototype.identity'));
      const reopened = { by: by.trim(), at: now.toISOString() };
      record.superseded = [...(record.superseded ?? []), { ...held, reopened }];
      delete record.approved;
    },
    write,
  );
}
