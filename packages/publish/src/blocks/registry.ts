import {
  type BlockDefinition,
  type BlockDefinitions,
  zBlockType,
} from '@buffcore/contracts/content';
import { type App, type Contribution, registry } from '@buffcore/server';
import { coreBlocks } from './core/index.ts';

const core = new Map(coreBlocks.map((def) => [def.type, def]));

/** An upload field's path in a block's settings: `uploadId`, `cards.*.image` (`*`: each item). */
const UPLOAD_PATH = /^[A-Za-z_][A-Za-z0-9_]*(\.([A-Za-z_][A-Za-z0-9_]*|\*))*$/;

/**
 * The start's check on a block definition (contract 1): keyed by its type, a version from 1, an
 * upgrade from every earlier version, and none from the current version or past it, so versions
 * only go up; its upload fields, if any, are paths of setting keys. One owner per type: a core block's type is publish's own, and a key added by two
 * packages stops the start (the composition's rule).
 */
export function checkBlock(def: BlockDefinition, key: string): string | undefined {
  if (def.type !== key) return `its key must be its type, "${def.type}"`;
  if (core.has(key)) return `"${key}" is a core block: use it, don't define it again`;
  if (!zBlockType.safeParse(def.type).success) return `"${def.type}" isn't a block type`;
  if (!Number.isInteger(def.version) || def.version < 1)
    return `its version must be a whole number from 1, not ${def.version}`;
  const upgrades = def.upgrades ?? {};
  for (let v = 1; v < def.version; v++) {
    if (typeof upgrades[v] !== 'function') return `it needs an upgrade from version ${v}`;
  }
  const extra = Object.keys(upgrades).find((v) => !(Number(v) >= 1 && Number(v) < def.version));
  if (extra !== undefined)
    return `an upgrade from version ${extra} doesn't lead to version ${def.version}`;
  const path = def.uploads?.find((p) => typeof p !== 'string' || !UPLOAD_PATH.test(p));
  if (path !== undefined)
    return `its upload field "${String(path)}" must be setting keys joined by dots, "*" for each item of a list`;
}

/** The blocks a release knows, by type: a piece or the product adds them with `addBlocks(...)`. */
export const blockDefinitions = registry<BlockDefinition>('publish.blocks', { check: checkBlock });

/** What a package puts in `contributes` to declare its blocks, each under its type. */
export const addBlocks = (...defs: BlockDefinition[]): Contribution =>
  blockDefinitions.add(Object.fromEntries(defs.map((def) => [def.type, def])));

const known = new WeakMap<App, BlockDefinitions>();

/**
 * The blocks this release knows: the core blocks, which publish brings to every product, and every
 * block a package added. (An extension's own entries must carry its key, so the core blocks are
 * built in rather than contributed; that keeps their types short.)
 */
export function blocksOf(app: App): BlockDefinitions {
  const cached = known.get(app);
  if (cached) return cached;
  const all: BlockDefinitions = new Map([...core, ...blockDefinitions.entries(app)]);
  known.set(app, all);
  return all;
}
