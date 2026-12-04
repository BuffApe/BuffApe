import { approvalHolds, isAgentChoice, type Signature } from '@buffcore/contracts/approvals';
import { createI18n } from '@buffcore/i18n';
import type { themes } from '@buffcore/tokens';
import { ApprovalRefusal, ruleT } from '../approval-rules.ts';
import { personHeld, supersedes } from '../prototype/supersede.ts';
import {
  approveVersion,
  pickVersion,
  readVersions,
  VersionRefusal,
} from '../prototype/versions.ts';
import { hostGit } from '../safe-git.ts';
import { en } from './approve.en.ts';
import { es } from './approve.es.ts';
import { type Difference, snapshotDifferences } from './approve-evidence.ts';
import {
  BrandChanged,
  brandFingerprint,
  brandHolds,
  readBrandApproval,
  signBrand,
} from './brand-approval.ts';
import { prototypeApprovalOnMain } from './chat/worktree.ts';
import { HostSaveRefusal, publishSave, type SaveSource } from './host-save.ts';
import { savePrototypeApproval } from './save-route.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const t = (key: keyof typeof en) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
  );
/** Reads only (config, HEAD, status): none of the product's hooks runs (safe-git.ts). */
const git = async (root: string, args: string[]) => (await hostGit(root, args)).trim();

export async function brandApproval(
  root: string,
  direction: keyof typeof themes,
  signer?: string,
  role?: string,
  agent?: string,
  fingerprint?: string,
  source?: SaveSource,
) {
  const by = signer ?? (await git(root, ['config', 'user.email']).catch(() => ''));
  if (!by) return { status: 400, body: { error: t('ui.brand.identity') } };
  const commit = await git(root, ['rev-parse', '--verify', 'HEAD']).catch(() => null);
  if (!commit) return { status: 409, body: { error: t('ui.brand.commitFirst') } };
  try {
    if (fingerprint !== undefined && fingerprint !== (await brandFingerprint(root, direction)))
      throw new BrandChanged();
    if ((await brandHolds(root)) && !isAgentChoice(readBrandApproval(root)))
      return { status: 409, body: { error: t('ui.brand.approved') } };
    const record = await signBrand(
      root,
      direction,
      by,
      commit,
      role,
      agent,
      fingerprint,
      !source?.save,
    );
    if (source?.save)
      await publishSave(
        root,
        'brand-approval',
        'design/approval.json',
        `${JSON.stringify(record, null, 2)}\n`,
        source,
      );
    return { status: 201, body: record };
  } catch (error) {
    if (error instanceof HostSaveRefusal) return { status: 409, body: error.result() };
    if (error instanceof BrandChanged)
      return { status: 409, body: { reason: 'brand-stale', error: t('ui.brand.stale') } };
    if (error instanceof ApprovalRefusal || error instanceof VersionRefusal)
      return { status: 409, body: { error: error.message } };
    throw error;
  }
}

/** Reuse the terminal's immutable BR27 record; only this guarded door establishes presence. */
const missing = (change: string, version: number) =>
  t('ui.prototype.missing').replace('{change}', change).replace('{version}', String(version));

/** The refusal for a version whose snapshot no longer holds: every difference named, then the next step. */
function staleWords(differences: Difference[]) {
  const fill = (key: keyof typeof en, values: Record<string, string> = {}) =>
    Object.entries(values).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, () => value),
      t(key),
    );
  const what = differences.map((d) =>
    fill(`ui.prototype.stale.${d.kind}`, {
      count: String(d.count),
      names: d.names.join(', ') + (d.count > d.names.length ? ', …' : ''),
    }),
  );
  const save = differences.some((d) => d.kind === 'uncommitted');
  const record = differences.some((d) => d.kind !== 'uncommitted');
  return [
    fill('ui.prototype.stale', { what: what.join('; ') }),
    record ? t('ui.prototype.stale.record') : '',
    save ? t('ui.prototype.stale.save') : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** What an unexpected error is, in a word (a failed command, its code, else its name): no message, no path. */
const reasonOf = (error: unknown) =>
  !(error instanceof Error)
    ? typeof error
    : 'status' in error && typeof error.status === 'number'
      ? 'command'
      : ((error as NodeJS.ErrnoException).code ?? error.name);

export async function prototypeApproval(
  root: string,
  request: { change: string; version: number },
  signer?: string,
  role?: string,
  agent?: string,
  source?: SaveSource,
  ai?: Signature['ai'],
) {
  let stage: 'unchecked' | 'unexpected' = 'unexpected';
  try {
    if (agent === '') throw new VersionRefusal(ruleT('approvals.artifact'));
    const record = readVersions(root, request.change);
    // A person may sign the newest saved version beside a held approval, with a first approval's
    // checks; the held one stays in force until the new round holds (supersede.ts).
    const held =
      record.approved &&
      personHeld(record.approved.approval) &&
      approvalHolds(record.approved.approval, new Date()) &&
      (agent !== undefined ||
        record.approved.version === request.version ||
        !supersedes(record, request.version));
    if (
      held &&
      (record.approved?.version !== request.version ||
        (await prototypeApprovalOnMain(root, request.change)))
    )
      approveVersion(root, request.change, request.version, '', new Date(), undefined, agent);
    if (!record.versions.some((v) => v.version === request.version))
      return { status: 404, body: { error: missing(request.change, request.version) } };
    const by = signer ?? (await git(root, ['config', 'user.email']).catch(() => ''));
    if (!by) return { status: 400, body: { error: t('ui.prototype.identity') } };
    if (
      held &&
      (agent !== undefined ||
        !record.approved?.approval.signatures.some((s) => s.by === by && s.agent === undefined))
    )
      approveVersion(root, request.change, request.version, '', new Date(), undefined, agent);
    if (!held) {
      stage = 'unchecked';
      const differences = snapshotDifferences(root, pickVersion(record, request.version));
      stage = 'unexpected';
      if (differences.length) return { status: 409, body: { error: staleWords(differences) } };
    }
    const approve = (write = true) =>
      held
        ? record
        : approveVersion(
            root,
            request.change,
            request.version,
            by,
            new Date(),
            role,
            agent,
            write,
            ai,
          );
    const body = await savePrototypeApproval(root, request.change, approve, by, agent, source);
    return { status: 201, body };
  } catch (error) {
    if (error instanceof HostSaveRefusal) return { status: 409, body: error.result() };
    if (error instanceof VersionRefusal) return { status: 409, body: { error: error.message } };
    // Never "stale" for an error nobody expected: log it and say what it was.
    console.error(
      `ape studio: approving ${request.change} v${request.version} failed (${stage}): ${reasonOf(error)}: ${String(
        (error as Error)?.message,
      )
        .split('\n')[0]
        ?.slice(0, 200)}`,
    );
    return {
      status: 409,
      body: { error: t(`ui.prototype.${stage}`).replace('{reason}', reasonOf(error)) },
    };
  }
}
