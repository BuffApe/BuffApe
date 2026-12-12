import {
  type BlockDefinitions,
  Body,
  checkBody,
  type DeployCheckFailure,
  issuePaths,
  type RecordKindDef,
} from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import { CONTENT_SQL } from '@buffcore/modules/content';
import type { z } from 'zod';

/** One published or draft version of a record, as the check reads it. */
export interface VersionRow {
  id: string;
  item_id: string;
  state: 'draft' | 'published';
  content: Record<string, unknown>;
  kind: string;
  key: string;
  locale: string;
}

/** Before every version ID (version IDs are UUIDs, read in their order). */
export const FIRST = '00000000-0000-0000-0000-000000000000';

/**
 * The next batch of published and draft versions, after `after`, in ID order: those of the given
 * record kinds, and those of any other item that holds a record's path (a record kind this release
 * no longer registers). Read only, with no locks: the check runs in one read-only snapshot.
 * `previous` versions aren't read (contract 1): restoring one runs the upgrades then.
 */
export function readBatch(
  em: EntityManager,
  kinds: readonly string[],
  after: string,
  size: number,
): Promise<VersionRow[]> {
  const ofKinds = kinds.length ? 'i.kind in (?) or ' : '';
  return em.execute<VersionRow[]>(
    `select v.id, v.item_id, v.state, v.content, i.kind, i.key, i.locale
     from ${CONTENT_SQL.versions} v join ${CONTENT_SQL.items} i on i.id = v.item_id
     where (${ofKinds}exists (select 1 from publish_paths p where p.item_id = i.id))
       and v.state in ('published', 'draft') and v.id > ?::uuid
     order by v.id limit ?`,
    [...(kinds.length ? [kinds] : []), after, size],
  );
}

/** What the check found for one version: its upgraded body (and how many blocks changed), or why it fails. */
export type VersionCheck =
  | { ok: true; body: Body; upgraded: number; types: string[] }
  | { ok: false; failure: DeployCheckFailure; types: string[] };

/** Problems only a newer release's saving leaves: an owner may accept them to go back. */
const NEWER = new Set(['newer_version', 'unknown_type']);

function failureOf(
  row: VersionRow,
  found: Pick<DeployCheckFailure, 'problems' | 'fieldIssues'> & { unknownKind?: boolean },
): DeployCheckFailure {
  const path = row.content.path;
  const newer =
    found.unknownKind ||
    (found.fieldIssues.length === 0 && found.problems.every((p) => NEWER.has(p.problem)));
  return {
    itemId: row.item_id,
    versionId: row.id,
    kind: row.kind,
    key: row.key,
    locale: row.locale,
    path: typeof path === 'string' ? path : null,
    state: row.state,
    ...found,
    newer: Boolean(newer),
  };
}

/** A version of a record kind this release doesn't register: saved by another release. */
export const unknownKind = (row: VersionRow): DeployCheckFailure =>
  failureOf(row, { problems: [], fieldIssues: [], unknownKind: true });

/**
 * One version against this release: its body's blocks upgraded and checked (`checkBody`, with
 * the kind's allowed blocks), and its content against the kind's schema with the upgraded body
 * (which also refuses a body that isn't a list of blocks).
 */
export function checkVersion(
  blocks: BlockDefinitions,
  def: RecordKindDef,
  schema: z.ZodType,
  row: VersionRow,
): VersionCheck {
  const shape = Body.safeParse(row.content.body);
  const types = shape.success ? shape.data.map((block) => block.type) : [];
  const checked = shape.success ? checkBody(blocks, shape.data, def.blocks) : null;
  const body = checked?.ok ? checked.body : row.content.body;
  const parsed = schema.safeParse({ ...row.content, body });
  if (checked?.ok && parsed.success)
    return { ok: true, body: checked.body, upgraded: checked.upgraded, types };
  const failure = failureOf(row, {
    problems: checked && !checked.ok ? checked.problems : [],
    fieldIssues: parsed.success ? [] : parsed.error.issues.flatMap(issuePaths),
  });
  return { ok: false, types, failure };
}
