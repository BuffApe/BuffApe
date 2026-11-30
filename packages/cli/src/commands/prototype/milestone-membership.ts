import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { milestoneKeySchema } from '@buffcore/contracts/approvals';
import { isAlias, isMap, isScalar, parseDocument } from 'yaml';
import { ApprovalRefusal } from '../approval-rules.ts';
import { type Change, readChange } from '../change-file.ts';
import { parseRoadmap } from '../ui/plan-files.ts';
import { t } from './messages.ts';
import { committedPlan, milestoneGitText, requireSource } from './milestone-git.ts';
import { historyUnchanged } from './milestone-history.ts';

export function planSource(root: string, ref?: string) {
  if (ref) return committedPlan(root, ref);
  const texts = new Map<string, string>();
  return {
    preload: () => {},
    read: (path: string) => {
      if (!texts.has(path))
        texts.set(path, readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n'));
      return texts.get(path) as string;
    },
    files: (path: string) =>
      existsSync(join(root, path))
        ? readdirSync(join(root, path), { recursive: true, withFileTypes: true })
            .filter(
              (entry) =>
                entry.isFile() ||
                (entry.isSymbolicLink() &&
                  statSync(join(entry.parentPath, entry.name), {
                    throwIfNoEntry: false,
                  })?.isFile()),
            )
            .map(
              (entry) =>
                `${path}/${relative(join(root, path), join(entry.parentPath, entry.name)).replaceAll('\\', '/')}`,
            )
        : [],
  };
}
export type PlanSource = ReturnType<typeof planSource>;
export class MilestoneVersionRefusal extends ApprovalRefusal {}
export function milestoneRefusal(milestone: string, reason: string): never {
  throw new MilestoneVersionRefusal(t('prototype.milestoneInvalid', { milestone, reason }));
}

const keyLike = (value: string) => /^\s*m-/i.test(value);
function headerKey(text: string): string | undefined {
  const front = /^---\r?\n([\s\S]*?)(?:\r?\n---(?:\r?\n|$)|$)/.exec(text.trimStart())?.[1];
  if (!front) return;
  // Read the field even when another field is malformed; no raw-text fallback can hide a key.
  const document = parseDocument(front);
  if (!isMap(document.contents)) return;
  for (const pair of document.contents.items) {
    const field = isAlias(pair.key) ? pair.key.resolve(document) : pair.key;
    if (!isScalar(field) || field.value !== 'milestone') continue;
    const node = isAlias(pair.value) ? pair.value.resolve(document) : pair.value;
    const value = isScalar(node) ? node.value : undefined;
    if (typeof value !== 'string' || !keyLike(value)) continue;
    if (document.errors.length || !milestoneKeySchema.safeParse(value).success)
      milestoneRefusal('M-NNN', t('prototype.milestoneKey'));
    return value;
  }
}

/** The approval choke point shares membership's exact adoption and malformed-key rules. */
export function declaresMilestoneKey(text: string): boolean {
  try {
    return headerKey(text) !== undefined;
  } catch (error) {
    if (error instanceof MilestoneVersionRefusal) return true;
    throw error;
  }
}

/** Exact keys adopt; malformed key-like values refuse; all other headings remain legacy. */
export function changeMilestone(source: PlanSource, change: string): string | undefined {
  const file = new RegExp(`^plan/changes/${change}-[^/]*\\.md$`);
  const files = source.files('plan/changes').filter((path) => file.test(path));
  const keys = files.flatMap((path) => {
    const key = headerKey(source.read(path));
    return key ? [key] : [];
  });
  const key = keys[0];
  if (key && files.length !== 1) milestoneRefusal(key, t('prototype.milestoneDuplicate'));
  return key;
}

export interface Member {
  change: Change;
  text: string;
}
/** Roadmap and headers must agree. No inferred adoption from a roadmap heading alone. */
export function readMilestoneMembership(source: PlanSource, milestone: string) {
  source.preload();
  if (!milestoneKeySchema.safeParse(milestone).success)
    milestoneRefusal('M-NNN', t('prototype.milestoneKey'));
  const { section } = milestoneRoadmap(source.read('plan/roadmap.md'), milestone);
  const members: Member[] = [];
  const ids = new Set<string>();
  for (const path of source
    .files('plan/changes')
    .filter((file) => file.endsWith('.md'))
    .sort()) {
    const text = source.read(path);
    const change = readChange(path.slice('plan/changes/'.length), text);
    if ('field' in change) milestoneRefusal(milestone, t('prototype.milestoneChanges'));
    if (ids.has(change.id)) milestoneRefusal(milestone, t('prototype.milestoneDuplicate'));
    ids.add(change.id);
    members.push({ change, text });
  }
  const listed = section.changes;
  const named = members.filter((entry) => entry.change.milestone === milestone);
  if (named.length !== listed.length || named.some((entry) => !listed.includes(entry.change.id)))
    milestoneRefusal(milestone, t('prototype.milestoneMembership'));
  return { covers: named.map((entry) => entry.change.id).sort(), members: named };
}

export function milestoneRoadmap(text: string, milestone: string) {
  const roadmap = parseRoadmap(text);
  const keyed = roadmap.map((entry) => ({
    ...entry,
    key: /^(M-\d{3})(?=$|\s|:)/.exec(entry.name)?.[1],
  }));
  const keys = keyed.flatMap((entry) => (entry.key ? [entry.key] : []));
  if (new Set(keys).size !== keys.length)
    milestoneRefusal(milestone, t('prototype.milestoneDuplicate'));
  const section = keyed.find((entry) => entry.key === milestone);
  if (!section) milestoneRefusal(milestone, t('prototype.milestoneRoadmap'));
  const listed = section.changes;
  if (
    new Set(listed).size !== listed.length ||
    listed.some((id) => roadmap.filter((entry) => entry.changes.includes(id)).length !== 1)
  )
    milestoneRefusal(milestone, t('prototype.milestoneMembership'));
  return { roadmap, section };
}
export type MilestoneMembership = ReturnType<typeof readMilestoneMembership>;

/** Caches belong to this synchronous resolution only; no positive decision survives a use. */
export function milestoneContext(root: string) {
  let head: string | undefined;
  const sources = new Map<string | undefined, PlanSource>();
  const members = new Map<string, MilestoneMembership>();
  const source = (ref?: string) => {
    if (!sources.has(ref)) sources.set(ref, planSource(root, ref));
    return sources.get(ref) as PlanSource;
  };
  const membership = (milestone: string, commit: string) => {
    const key = `${milestone}:${commit}`;
    try {
      if (!members.has(key)) {
        head ??= milestoneGitText(root, ['rev-parse', '--verify', 'HEAD^{commit}']);
        requireSource(root, commit, head);
        members.set(key, readMilestoneMembership(source(commit), milestone));
      }
      return members.get(key) as MilestoneMembership;
    } catch (error) {
      if (error instanceof MilestoneVersionRefusal) throw error;
      return milestoneRefusal(milestone, t('prototype.milestoneSource'));
    }
  };
  const history = (milestone: string, commit: string, change: string) => {
    const frozen = membership(milestone, commit);
    try {
      return historyUnchanged(root, milestone, commit, head as string, frozen, change);
    } catch (error) {
      if (error instanceof MilestoneVersionRefusal) throw error;
      return milestoneRefusal(milestone, t('prototype.milestoneSource'));
    }
  };
  return { source, membership, history };
}
export const milestoneMembership = (root: string, milestone: string, commit: string) =>
  milestoneContext(root).membership(milestone, commit);
