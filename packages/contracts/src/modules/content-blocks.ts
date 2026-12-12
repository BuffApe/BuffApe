import { z } from 'zod';
import { zId } from '../common.ts';
import { CONTENT_VERSION_STATES } from './content-schemas.ts';

/**
 * Blocks and their versions (docs/plans/content-contracts.md, contract 1). A block is code: a
 * release ships its definition. A body is data: records store their blocks, each saved with the
 * version of the definition it was written against. Changing a block's settings ships an upgrade,
 * like a migration; `content-block-upgrade.ts` runs the chain and checks a body.
 */

/** A block's type, e.g. `hero` or `callout`; a product's own may carry a prefix (`acme.compare`). */
export const zBlockType = z
  .string()
  .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/, 'lowercase letters, digits and underscores');

/** A block's own ID within its body, for links (`#install`) and for edits that target one block. */
export const zBlockId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'lowercase letters, digits or dashes');

/**
 * A block as saved in a record: its type, the version of its definition its settings fit, and
 * the settings. The edge checks only this shape; the settings are checked against the definition
 * (`checkBody`). Marked `x-content-block`, so checks reading a schema know its `settings` are a
 * block's (profiles' settings check passes them).
 */
export const SavedBlock = z
  .object({
    type: zBlockType,
    version: z.number().int().min(1),
    id: zBlockId.optional(),
    settings: z.record(z.string(), z.unknown()),
  })
  .meta({ 'x-content-block': true });
export type SavedBlock = z.infer<typeof SavedBlock>;

/** The most blocks one body holds: a page past this is split into pages. */
export const MAX_BLOCKS = 500;

/** A record's body: its blocks in order. Block IDs are unique within it (`checkBody`). */
export const Body = z.array(SavedBlock).max(MAX_BLOCKS);
export type Body = z.infer<typeof Body>;

/**
 * Moves a block's settings from one version to the next. Pure: no reads, no clock, no randomness;
 * it may throw when the settings can't be moved, which counts as `upgrade_failed`.
 */
export type BlockUpgrade = (settings: Record<string, unknown>) => Record<string, unknown>;

/**
 * A block's definition, as a release ships it (server and admin editor; plain TypeScript, not an
 * edge shape). `upgrades[n]` moves settings from version n to n + 1, so a block at version 3 has
 * `upgrades[1]` and `upgrades[2]`, kept forever, like migrations: an old version restored from
 * history runs the whole chain.
 */
export interface BlockDefinition {
  type: string;
  /** The current version, from 1. */
  version: number;
  /** The settings at the current version. */
  settings: z.ZodType<Record<string, unknown>>;
  upgrades?: Readonly<Record<number, BlockUpgrade>>;
  /** Shown in the editor's block picker and read by agents; a catalog key, not a sentence. */
  labelKey?: string;
  /**
   * The settings that hold an upload's ID, at the current version, each a path of keys where `*`
   * steps into every item of a list (`uploadId`, `cards.*.image`). The media library finds where
   * each upload is used from these.
   */
  uploads?: readonly string[];
}

/** The blocks a release knows, by type. */
export type BlockDefinitions = ReadonlyMap<string, BlockDefinition>;

/**
 * Why a block can't be saved, published or upgraded:
 * - `unknown_type`: the running release has no block of this type (removed, or written by another
 *   release): "the release lacks this block";
 * - `newer_version`: saved at a version past the definition's (written by a newer release);
 * - `missing_upgrade`: the chain has a gap, so the version can't reach the current one;
 * - `upgrade_failed`: an upgrade threw;
 * - `invalid_settings`: the settings, upgraded, don't fit the current schema;
 * - `duplicate_id`: two blocks in one body share an ID;
 * - `not_allowed`: the record's kind limits its blocks (`RecordKindDef.blocks`) and this isn't one.
 */
export const BLOCK_PROBLEMS = [
  'unknown_type',
  'newer_version',
  'missing_upgrade',
  'upgrade_failed',
  'invalid_settings',
  'duplicate_id',
  'not_allowed',
] as const;
export type BlockProblemCode = (typeof BLOCK_PROBLEMS)[number];

/** One block's problem, by its place in the body (`index`, from 0). */
export const BlockProblem = z.object({
  index: z.number().int().min(0),
  type: z.string(),
  version: z.number().int(),
  id: z.string().optional(),
  problem: z.enum(BLOCK_PROBLEMS),
  /** For `invalid_settings`: field paths under the block's settings, and their messages. */
  issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  /** For `missing_upgrade`: the version whose upgrade is missing. */
  from: z.number().int().optional(),
});
export type BlockProblem = z.infer<typeof BlockProblem>;

/**
 * One record the deploy check found failing: which version of which item, and its blocks'
 * problems (and its fields', when a kind's fields changed and the record no longer fits).
 * `unknownKind`: its record kind isn't registered by this release. `newer`: it was saved by a
 * newer release (only `newer_version`, `unknown_type` or an unknown kind, nothing an upgrade
 * could fix), which an owner may accept to go back (`--accept-newer-content`).
 */
export const DeployCheckFailure = z.object({
  itemId: zId,
  versionId: zId,
  kind: z.string(),
  key: z.string(),
  locale: z.string(),
  path: z.string().nullable(),
  /** `draft` covers a scheduled draft too; `previous` versions aren't checked (see the plan). */
  state: z.enum(CONTENT_VERSION_STATES),
  problems: z.array(BlockProblem),
  fieldIssues: z.array(z.object({ path: z.string(), message: z.string() })),
  unknownKind: z.boolean().optional(),
  newer: z.boolean().optional(),
});
export type DeployCheckFailure = z.infer<typeof DeployCheckFailure>;

/**
 * What the deploy check reports (`ape deploy`, before the new release takes traffic). It only
 * reads: with `passed: false` the deploy is refused; with `passed: true` nothing is changed, and
 * records are upgraded as the new release reads and saves them. Records saved by a newer release
 * refuse unless the owner accepts them, when they are `warnings` instead.
 */
export const DeployCheckResult = z.object({
  passed: z.boolean(),
  /** The release checked, e.g. its version or image tag. */
  release: z.string(),
  /** Versions read: every published and draft version of every record kind. */
  checked: z.number().int().min(0),
  /** Versions with blocks this release upgrades as they are read and saved (nothing is written). */
  upgraded: z.number().int().min(0),
  /** Blocks in use, by type: what the studio shows before a block changes. */
  usage: z.record(z.string(), z.number().int().min(0)),
  /** Every failing version, at most `MAX_REPORTED_FAILURES`; `failing` counts them all. */
  failures: z.array(DeployCheckFailure),
  failing: z.number().int().min(0),
  /** Versions saved by a newer release, accepted by the owner; `warned` counts them all. */
  warnings: z.array(DeployCheckFailure).default([]),
  warned: z.number().int().min(0).default(0),
});
export type DeployCheckResult = z.infer<typeof DeployCheckResult>;

export const MAX_REPORTED_FAILURES = 200;
