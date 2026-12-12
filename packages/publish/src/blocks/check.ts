import { Body, checkBody, upgradeBlock } from '@buffcore/contracts/content';
import type { App } from '@buffcore/server';
import { blocksRefused } from './errors.ts';
import { blocksOf } from './registry.ts';

/**
 * A body as it is saved, and how many of its blocks an upgrade changed: every block checked
 * against the blocks this release knows and brought to its current version, or the refusal naming
 * each failing block and field. A body that isn't even a list of blocks is left as it came, for
 * the kind's schema to refuse with the rest of the content. `allowed` is the kind's `blocks`, when
 * it sets them.
 */
export function savedBody(
  app: App,
  body: unknown,
  allowed?: readonly string[],
): { body: unknown; upgraded: number } {
  const shape = Body.safeParse(body);
  if (!shape.success) return { body, upgraded: 0 };
  const checked = checkBody(blocksOf(app), shape.data, allowed);
  if (!checked.ok) throw blocksRefused('body/content/body', checked.problems);
  return { body: checked.body, upgraded: checked.upgraded };
}

/**
 * A stored body as this release uses it: each block brought to its current version in memory,
 * nothing written (a save stores it so). The one way a record's body is read for use. A block
 * this release can't show (a type it lacks, a newer version) is left as stored, for the renderer
 * to skip and log; a body that isn't a list of blocks is left as it is.
 */
export function currentBody(app: App, body: unknown): unknown {
  const shape = Body.safeParse(body);
  if (!shape.success) return body;
  const blocks = blocksOf(app);
  return shape.data.map((block) => {
    const upgraded = upgradeBlock(blocks, block);
    return upgraded.ok ? upgraded.block : block;
  });
}

/**
 * Before a draft goes live: refused when this release can't show every block in it, e.g. a type
 * it lacks (`unknown_type`), a version written by a newer release (`newer_version`), or a type
 * its kind doesn't allow (`not_allowed`). The draft
 * itself isn't changed: it is upgraded when it is read for use or saved.
 */
export function checkPublishable(app: App, body: Body, allowed?: readonly string[]): void {
  const checked = checkBody(blocksOf(app), body, allowed);
  if (!checked.ok) throw blocksRefused('draft/body', checked.problems);
}
