import { readChange } from '../change-file.ts';
import { readBlobs, readObjects } from './milestone-blobs.ts';
import { milestoneGitText } from './milestone-git.ts';
import { type MilestoneMembership, milestoneRoadmap } from './milestone-membership.ts';
import { changeTrees } from './milestone-trees.ts';

/** One history walk includes every newly reachable side commit, not just the source's descendants. */
export function historyUnchanged(
  root: string,
  milestone: string,
  source: string,
  head: string,
  frozen: MilestoneMembership,
  change: string,
): boolean {
  return historyMembers(root, milestone, source, head, frozen, false).has(change);
}

/**
 * The frozen members whose brief and membership held at every commit since `source`, in one walk.
 * `additions`: a completed grant survives added members; removals and moves never.
 */
export function historyMembers(
  root: string,
  milestone: string,
  source: string,
  head: string,
  frozen: MilestoneMembership,
  additions: boolean,
): Set<string> {
  const kept = new Set(frozen.covers);
  if (source === head) return kept;
  const commits = milestoneGitText(root, ['log', '--format=%H', `${source}..${head}`])
    .split('\n')
    .filter(Boolean);
  if (!commits.length) return kept;
  const requests = commits.flatMap((sha) => [`${sha}:./plan/roadmap.md`, `${sha}:./plan/changes`]);
  const objects = readObjects(root, requests);
  const roots = [...objects.values()].filter((object) => object?.kind === 'tree');
  const trees = changeTrees(
    root,
    roots.filter((object) => object !== null),
  );
  const blobs = readBlobs(root, trees.blobs);
  const covers = (ids: string[]) =>
    additions
      ? frozen.covers.every((id) => ids.includes(id))
      : JSON.stringify([...ids].sort()) === JSON.stringify(frozen.covers);
  const treeResults = new Map<string, Set<string>>();
  const roadmapResults = new Map<string, boolean>();
  const parsed = new Map<string, ReturnType<typeof readChange>>();
  for (const sha of commits) {
    const roadmap = objects.get(`${sha}:./plan/roadmap.md`);
    const tree = objects.get(`${sha}:./plan/changes`);
    if (roadmap?.kind !== 'blob' || tree?.kind !== 'tree') return new Set();
    if (!roadmapResults.has(roadmap.id)) {
      try {
        const { section } = milestoneRoadmap(roadmap.bytes.toString('utf8'), milestone);
        roadmapResults.set(roadmap.id, covers(section.changes));
      } catch {
        roadmapResults.set(roadmap.id, false);
      }
    }
    if (!treeResults.has(tree.id))
      treeResults.set(
        tree.id,
        unchangedTree(trees.files(tree.id), blobs, parsed, milestone, frozen, covers),
      );
    if (!roadmapResults.get(roadmap.id)) return new Set();
    for (const id of kept) if (!treeResults.get(tree.id)?.has(id)) kept.delete(id);
  }
  return kept;
}

function unchangedTree(
  files: { name: string; id: string }[],
  blobs: Map<string, string | null>,
  parsed: Map<string, ReturnType<typeof readChange>>,
  milestone: string,
  frozen: MilestoneMembership,
  covers: (ids: string[]) => boolean,
): Set<string> {
  const covered: string[] = [];
  const ids = new Set<string>();
  const same = new Set<string>();
  for (const file of files.filter((entry) => entry.name.endsWith('.md'))) {
    const text = blobs.get(file.id);
    if (text === undefined || text === null) return new Set();
    const key = `${file.name}:${file.id}`;
    if (!parsed.has(key)) parsed.set(key, readChange(file.name, text));
    const member = parsed.get(key);
    if (!member || 'field' in member || ids.has(member.id)) return new Set();
    ids.add(member.id);
    if (member.milestone === milestone) covered.push(member.id);
    const reviewed = frozen.members.find((entry) => entry.change.id === member.id);
    if (reviewed && member.file === reviewed.change.file && text === reviewed.text)
      same.add(member.id);
  }
  return covers(covered) ? same : new Set();
}
