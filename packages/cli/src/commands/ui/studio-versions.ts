import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prototypeVersionsSchema } from '@buffcore/contracts/approvals';
import type { StudioState } from '@buffcore/contracts/workbench';
import { MilestoneVersionsPending, requireLegacyChange } from '../prototype/milestone-key.ts';
import { heldOnly, readVersions } from '../prototype/versions.ts';

/** Host approval reads only the requested change; local signatures are not evidence. */
export function authorityVersion(root: string, change: string) {
  requireLegacyChange(root, change);
  if (!/^C-\d{3,}$/.test(change)) throw new Error();
  const value = JSON.parse(
    readFileSync(join(root, 'prototype/versions', `${change}.json`), 'utf8'),
  );
  const record = prototypeVersionsSchema.parse({ change: value.change, versions: value.versions });
  if (record.change !== change) throw new Error();
  return record;
}

/** A refused row is display data, never an approval and never a failed whole-Studio response. */
export function studioVersions(
  root: string,
  hosted = false,
  changes: string[] = [],
): NonNullable<StudioState['versions']> {
  const directory = join(root, 'prototype/versions');
  const saved = existsSync(directory)
    ? readdirSync(directory)
        .filter((name) => /^C-\d{3,}\.json$/.test(name))
        .map((name) => name.slice(0, -5))
    : [];
  const rows: NonNullable<StudioState['versions']> = [];
  for (const change of [...new Set([...saved, ...changes])].sort()) {
    try {
      requireLegacyChange(root, change);
      // Preserve the old projection: unrecorded legacy changes have no version row.
      if (saved.includes(change))
        rows.push(hosted ? authorityVersion(root, change) : heldOnly(readVersions(root, change)));
    } catch (error) {
      if (!(error instanceof MilestoneVersionsPending)) throw error;
      rows.push({ change, versions: [], approvalRefusal: error.message });
    }
  }
  return rows;
}
