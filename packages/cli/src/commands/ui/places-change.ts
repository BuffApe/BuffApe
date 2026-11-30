import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { type ApprovalRule, ruleDeadline, signerNamed } from '@buffcore/contracts/approvals';
import type { PlaceGrant, PlanFacts, Viewer, WorkFacts } from '@buffcore/contracts/workbench';
import { ApprovalRefusal, ruleFromText } from '../approval-rules.ts';
import { fourAtATime } from '../change-screens.ts';
import { configObject, literalGrants } from '../extension/config-text.ts';
import {
  declaredPlaces,
  fingerprint,
  parsePlaces,
  unapprovedPlaces,
} from '../extension/places-approval.ts';
import { t } from '../extension/places-messages.ts';
import { mainCommit } from '../main-ref.ts';
import { hostGit, localGitEnv } from '../safe-git.ts';
import { readPlanChanges } from './plan-files.ts';
import { changeCheckout, changeSaveRef } from './save-change.ts';
import { savePathReason } from './save-paths.ts';

const config = 'buffcore.config.ts';
export const placesFile = 'plan/places.json';
const git = (root: string, args: string[]) =>
  hostGit(root, args, { env: localGitEnv, timeout: 10_000 });
const line = (text: string) => text.replace(/\r?\n$/, '');
const grantsIn = (text: string) => literalGrants(configObject(text).fields);
export const placesLocalSigner = (root: string) =>
  git(root, ['config', '--get', 'user.email']).then(
    (email) => email.trim(),
    () => '',
  );

/** Read only ordinary blobs at a pinned commit. A branch's config is never executed. */
async function blob(root: string, commit: string, file: string) {
  const entry = await git(root, ['ls-tree', '-z', commit, '--', `./${file}`]);
  if (!entry) return undefined;
  const match = /^100(?:644|755) blob ([a-f0-9]{40}|[a-f0-9]{64})\t[^\0]+\0$/.exec(entry);
  if (!match?.[1]) throw new Error();
  return git(root, ['cat-file', 'blob', match[1]]);
}

async function mainPlaces(root: string) {
  const head = await mainCommit(root, git);
  const policy = await blob(root, head, 'plan/approvals.md');
  return {
    head,
    rule: policy === undefined ? undefined : ruleFromText(policy, 'places'),
  };
}

async function checkout(root: string, change: string, branch: string) {
  const target = await changeCheckout(root, change);
  const ref = await changeSaveRef(root, change, target);
  if (ref !== `refs/heads/${branch}`) throw new ApprovalRefusal(t('places.branch'));
  const path = join(target.tree, target.offset);
  if (target.offset && savePathReason(target.tree, [target.offset]))
    throw new ApprovalRefusal(t('places.branch'));
  const [symbolic, head, direct] = await Promise.all([
    git(path, ['symbolic-ref', '--quiet', '--no-recurse', 'HEAD']),
    git(path, ['rev-parse', '--verify', `${ref}^{commit}`]),
    git(path, ['symbolic-ref', '--quiet', '--no-recurse', ref]).then(
      () => false,
      (error: { code?: number }) => error.code === 1,
    ),
  ]);
  if (!direct || line(symbolic) !== ref) throw new ApprovalRefusal(t('places.branch'));
  return { ref, head: line(head), path };
}

async function changePlaces(
  root: string,
  change: string,
  branch: string,
  main: Awaited<ReturnType<typeof mainPlaces>>,
) {
  const target = await checkout(root, change, branch);
  const grants = await grantsAt(target.path, target.head);
  const declared = declaredPlaces(grants);
  if (!declared.length) return { target, places: [], pending: [] };
  const committed = await blob(target.path, target.head, placesFile);
  const record = parsePlaces(committed);
  const pending = unapprovedPlaces(declared, record.approvals, main.rule);
  const missing = new Set(pending.map(fingerprint));
  const places: PlaceGrant[] = declared.map((place) => {
    const grant = grants[place.extension];
    if (!grant) throw new Error();
    return {
      ...place,
      package: grant.package,
      reads: [...(grant.reads ?? [])],
      approved: !missing.has(fingerprint(place)),
    };
  });
  const revision = createHash('sha256')
    .update(JSON.stringify([target.ref, target.head, places, main.rule]))
    .digest('hex');
  return { target, places, pending, revision, record, committed };
}

async function grantsAt(root: string, ref: string) {
  const text = await blob(root, ref, config);
  return text === undefined ? {} : grantsIn(text);
}

async function readPlaceFacts(
  root: string,
  { id, branch }: PlanFacts['changes'][number],
  main: Awaited<ReturnType<typeof mainPlaces>>,
  signerAllowed?: boolean,
) {
  if (!declaredPlaces(await grantsAt(root, `refs/heads/${branch}`)).length) return;
  const result = await changePlaces(root, id, branch, main);
  if (result.revision) return { revision: result.revision, grants: result.places, signerAllowed };
}

async function plannedBranch(root: string, change: string) {
  const planned = (await readPlanChanges(root)).filter((entry) => entry.id === change);
  if (planned.length !== 1 || !planned[0]) throw new ApprovalRefusal(t('places.change'));
  return planned[0].branch;
}

export async function plannedPlaceApproval(root: string, change: string) {
  const branch = await plannedBranch(root, change);
  const main = await mainPlaces(root);
  const snapshot = await changePlaces(root, change, branch, main);
  return {
    ...snapshot,
    rule: main.rule,
    async current() {
      const current = await checkout(root, change, branch);
      return (
        current.path === snapshot.target.path &&
        current.ref === snapshot.target.ref &&
        current.head === snapshot.target.head &&
        (await plannedBranch(root, change)) === branch &&
        (await mainCommit(root, git)) === main.head
      );
    },
  };
}

export function isPlacesSigner(rule: ApprovalRule, by: string, role?: string) {
  return signerNamed(rule, by, role) && Date.now() <= ruleDeadline(rule);
}

/** Work polls committed facts from its own change checkouts. An unreadable checkout supplies none. */
export async function withPlacesFacts(
  root: string,
  plan: PlanFacts,
  work?: WorkFacts,
  person?: { viewer: Viewer; hosted?: boolean },
): Promise<PlanFacts> {
  const active = new Set(
    work?.worktrees.filter((tree) => tree.merge !== 'merged').map((tree) => tree.branch),
  );
  const counts = new Map<string, number>();
  for (const { id } of plan.changes) counts.set(id, (counts.get(id) ?? 0) + 1);
  const changes = plan.changes.filter(
    ({ branch, id, state }) => state !== 'merged' && active.has(branch) && counts.get(id) === 1,
  );
  if (!changes.length) return plan;
  const main = await mainPlaces(root).catch(() => undefined);
  if (!main) return plan;
  const rule = main.rule;
  const viewer = person?.viewer;
  const by =
    rule && viewer
      ? person.hosted
        ? (viewer.email ?? viewer.name)
        : await placesLocalSigner(root)
      : undefined;
  const signerAllowed =
    rule && viewer && by !== undefined
      ? isPlacesSigner(rule, by, person.hosted ? viewer.role : undefined)
      : undefined;
  const facts = await fourAtATime(changes, async (entry) => {
    const places = await readPlaceFacts(root, entry, main, signerAllowed).catch(() => undefined);
    return [entry.id, places] as const;
  });
  const places = new Map(facts);
  return {
    ...plan,
    changes: plan.changes.map((entry) => {
      const found = places.get(entry.id);
      return found ? { ...entry, places: found } : entry;
    }),
  };
}
