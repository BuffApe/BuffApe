import type { BlockDefinitions, BlockProblem, Body, SavedBlock } from './content-blocks.ts';

/**
 * The two pure helpers contract 1 defines (docs/plans/content-contracts.md): running a block's
 * upgrade chain, and checking a body against the blocks a release knows. The save action, the
 * publish action, the deploy check and the admin editor all call these, so they agree.
 */

/**
 * A Zod issue as field paths and messages, joined by `/`. An unknown key is refused at its own
 * name (`extra`, not the object holding it), one issue per key.
 */
export function issuePaths(issue: {
  path: readonly PropertyKey[];
  message: string;
  code?: string;
  keys?: readonly string[];
}): { path: string; message: string }[] {
  const at = issue.path.map(String);
  if (issue.code === 'unrecognized_keys' && issue.keys?.length)
    return issue.keys.map((key) => ({ path: [...at, key].join('/'), message: issue.message }));
  return [{ path: at.join('/'), message: issue.message }];
}

/** A block's place-free identity, as a problem names it. */
const base = (block: SavedBlock) => ({
  type: block.type,
  version: block.version,
  ...(block.id ? { id: block.id } : {}),
});

/** A block brought to its definition's current version, or why it can't be. */
export type BlockUpgradeResult =
  | { ok: true; block: SavedBlock; steps: number }
  | { ok: false; problem: Omit<BlockProblem, 'index'> };

/**
 * Runs `upgrades[v]` for v from the block's version up to the definition's current one, in order
 * (v1 → v2 → v3), then checks the settings against the current schema. The block keeps its type
 * and ID; `steps` counts the upgrades run (0 for a block already current). Never changes its input.
 */
export function upgradeBlock(definitions: BlockDefinitions, block: SavedBlock): BlockUpgradeResult {
  const named = base(block);
  const definition = definitions.get(block.type);
  if (!definition) return { ok: false, problem: { ...named, problem: 'unknown_type' } };
  if (block.version > definition.version)
    return { ok: false, problem: { ...named, problem: 'newer_version' } };
  let settings = structuredClone(block.settings);
  for (let v = block.version; v < definition.version; v++) {
    const upgrade = definition.upgrades?.[v];
    if (!upgrade) return { ok: false, problem: { ...named, problem: 'missing_upgrade', from: v } };
    try {
      settings = upgrade(settings);
    } catch {
      return { ok: false, problem: { ...named, problem: 'upgrade_failed', from: v } };
    }
  }
  const parsed = definition.settings.safeParse(settings);
  if (!parsed.success) {
    const issues = parsed.error.issues.flatMap(issuePaths);
    return { ok: false, problem: { ...named, problem: 'invalid_settings', issues } };
  }
  const upgraded: SavedBlock = {
    type: block.type,
    version: definition.version,
    ...(block.id ? { id: block.id } : {}),
    settings: parsed.data,
  };
  return { ok: true, block: upgraded, steps: definition.version - block.version };
}

/** A body brought to the current blocks, or every problem in it. */
export type BodyCheckResult =
  | { ok: true; body: Body; upgraded: number }
  | { ok: false; problems: BlockProblem[] };

/**
 * Checks a body against the blocks a release knows: each block is upgraded to its current version
 * and its settings checked; block IDs must be unique. Reports every problem, not only the first,
 * so an editor or the deploy check can show them all. `upgraded` counts the blocks an upgrade
 * changed; a body with none is returned as it came, apart from settings the schemas cleaned.
 * `allowed`, a kind's `blocks` when it sets them, refuses every other type as `not_allowed`.
 */
export function checkBody(
  definitions: BlockDefinitions,
  body: Body,
  allowed?: readonly string[],
): BodyCheckResult {
  const problems: BlockProblem[] = [];
  const out: SavedBlock[] = [];
  const seen = new Set<string>();
  let upgraded = 0;
  body.forEach((block, index) => {
    if (block.id !== undefined) {
      if (seen.has(block.id)) problems.push({ index, ...base(block), problem: 'duplicate_id' });
      seen.add(block.id);
    }
    if (allowed && !allowed.includes(block.type)) {
      problems.push({ index, ...base(block), problem: 'not_allowed' });
      return;
    }
    const result = upgradeBlock(definitions, block);
    if (!result.ok) problems.push({ index, ...result.problem });
    else {
      out.push(result.block);
      if (result.steps > 0) upgraded++;
    }
  });
  return problems.length ? { ok: false, problems } : { ok: true, body: out, upgraded };
}
