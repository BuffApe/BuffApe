// `ape design diff --against <commit> [--json]`: the tokens (resolved per theme and mode) and the
// components that changed since a commit's snapshot (its `design.json`), and the scenes they reach.
import { findRoot } from '../../project.ts';
import { printJson } from '../json.ts';
import { commitSnapshotFile } from '../prototype/commit-model.ts';
import { loadScenes } from '../prototype/snapshot-command.ts';
import { namesToken, viewSources } from './reach.ts';
import { type DesignState, designState } from './state.ts';

export interface TokenChange {
  theme: string;
  mode: string;
  token: string;
  /** null: the token is new. */
  from: string | null;
  /** null: the token is gone. */
  to: string | null;
}

export interface ComponentChange {
  file: string;
  change: 'added' | 'removed' | 'changed';
}

/** What `ape design diff --json` prints (AI_NATIVE.md). */
export interface DesignDiffResult {
  ok: boolean;
  against: { commit: string; snapshot: string };
  hash: { before: string; after: string };
  tokens: TokenChange[];
  components: ComponentChange[];
  /** Each scene a change reaches, and the tokens and component files that reach it. */
  scenes: { key: string; title: string; because: string[] }[];
}

/** Every token whose value differs, per theme and mode, between two states. */
export function tokenChanges(before: DesignState, after: DesignState): TokenChange[] {
  const changes: TokenChange[] = [];
  const keys = (a: object, b: object) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
  for (const theme of keys(before.tokens, after.tokens)) {
    const was = before.tokens[theme] ?? {};
    const now = after.tokens[theme] ?? {};
    for (const mode of keys(was, now))
      for (const token of keys(was[mode] ?? {}, now[mode] ?? {})) {
        const from = was[mode]?.[token] ?? null;
        const to = now[mode]?.[token] ?? null;
        if (from !== to) changes.push({ theme, mode, token, from, to });
      }
  }
  return changes;
}

export function componentChanges(before: DesignState, after: DesignState): ComponentChange[] {
  const files = [...new Set([...Object.keys(before.components), ...Object.keys(after.components)])];
  return files.sort().flatMap((file): ComponentChange[] => {
    const [was, now] = [before.components[file], after.components[file]];
    if (was === now) return [];
    return [
      { file, change: was === undefined ? 'added' : now === undefined ? 'removed' : 'changed' },
    ];
  });
}

/**
 * The scenes reached: a component file reaches each scene whose view imports it; a token, each
 * scene whose view's files name it. A token no product file names is read by BuffCore's own
 * components, which every scene shows: it reaches every scene.
 */
async function reached(root: string, tokens: string[], files: string[]) {
  const scenes = (await loadScenes(root)).scenes;
  const sources = await viewSources(root);
  const of = (s: { surface: string; view: string }) =>
    sources[s.surface]?.get(s.view) ?? new Map<string, string>();
  const everywhere = tokens.filter(
    (t) => !scenes.some((s) => [...of(s).values()].some((text) => namesToken(text, t))),
  );
  return scenes
    .map((s) => {
      const own = of(s);
      const because = [
        ...tokens.filter(
          (t) => everywhere.includes(t) || [...own.values()].some((text) => namesToken(text, t)),
        ),
        ...files.filter((f) => own.has(f)),
      ];
      return { key: s.key, title: s.title, because };
    })
    .filter((s) => s.because.length > 0);
}

export async function designDiff(root: string, against: string): Promise<DesignDiffResult> {
  const after = await designState(root);
  if (!after) throw new Error('No design/theme.ts here (the ape-design-system skill).');
  const before = commitSnapshotFile<DesignState>(
    root,
    against,
    'design.json',
    'a design system: run ape prototype snapshot and commit its report.json and design.json',
  );
  const tokens = tokenChanges(before.json, after);
  const components = componentChanges(before.json, after);
  const names = [...new Set(tokens.map((t) => t.token))];
  const files = components.map((c) => c.file);
  return {
    ok: true,
    against: { commit: before.commit, snapshot: before.snapshot },
    hash: { before: before.json.hash, after: after.hash },
    tokens,
    components,
    scenes: names.length + files.length > 0 ? await reached(root, names, files) : [],
  };
}

function print(r: DesignDiffResult): void {
  const against = `commit ${r.against.commit} (its snapshot ${r.against.snapshot})`;
  if (r.tokens.length + r.components.length === 0) {
    console.log(`The design system is as in ${against}: ${r.hash.after.slice(0, 12)}.`);
    return;
  }
  console.log(`Against ${against}: ${r.hash.before.slice(0, 12)} → ${r.hash.after.slice(0, 12)}`);
  if (r.tokens.length) console.log(`\nTokens (${r.tokens.length}):`);
  for (const t of r.tokens)
    console.log(`  ${t.token}  ${t.theme} · ${t.mode}: ${t.from ?? '(new)'} → ${t.to ?? '(gone)'}`);
  if (r.components.length) console.log(`\nComponents (${r.components.length}):`);
  for (const c of r.components) console.log(`  ${c.change.padEnd(8)} ${c.file}`);
  console.log(`\nScenes reached (${r.scenes.length}):`);
  for (const s of r.scenes) console.log(`  ${s.key}  ${s.title}  (${s.because.join(', ')})`);
}

/** `ape design diff --against <commit> [--json]`: exit 0, or 2 when it couldn't run. */
export async function diff(flags: { against: string; json?: boolean }): Promise<void> {
  const work = () => designDiff(findRoot(), flags.against);
  if (flags.json) return printJson(work);
  print(await work());
}
