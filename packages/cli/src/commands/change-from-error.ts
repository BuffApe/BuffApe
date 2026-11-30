// An error becomes a fix change (W13): `ape change new --from-error <group>` and the
// `ape mcp` tool `change_from_error` write one `fix` change file from an error group: what failed,
// where, how often, since when. The group is scrubbed when stored; the file adds no
// stack lines, message or person, only the frames' function and file names and IDs.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { EntityManager } from '@buffcore/db';
import { topFrames } from '@buffcore/modules/errors';
import { stringify } from 'yaml';
import { z } from 'zod';

/** An error group as the change is written from it, with its latest occurrence's stack. */
export interface ErrorGroupRow {
  id: string;
  title: string;
  source: string;
  where: string | null;
  status: string;
  count: number;
  first_seen_at: Date | string;
  last_seen_at: Date | string;
  first_release: string | null;
  last_release: string | null;
  stack: string | null;
  request_id: string | null;
}

/** What it wrote: the change's id and file, or the one already written for this group. */
export interface FromErrorResult {
  ok: true;
  id: string;
  file: string;
  existed: boolean;
}

const GROUP = `select g.id, g.title, g.source, g.where, g.status, g.count, g.first_seen_at,
  g.last_seen_at, g.first_release, g.last_release, e.stack, e.request_id
  from error_groups g left join lateral (select stack, request_id from error_events
    where group_id = g.id order by at desc limit 1) e on true
  where g.id = ?`;

/** The group, or an error naming it when there is none. */
export async function readErrorGroup(em: EntityManager, group: string): Promise<ErrorGroupRow> {
  if (!z.uuid().safeParse(group).success)
    throw new Error(`An error group is named by its id, a UUID (${group} is not one)`);
  const [row] = await em.execute<ErrorGroupRow[]>(GROUP, [group]);
  if (!row) throw new Error(`No error group ${group} (ape mcp's recent_errors lists them)`);
  return row;
}

const iso = (at: Date | string) => new Date(at).toISOString();

/** The change file's words: a `fix` with what failed, where, how often and since when. */
export function fixChangeText(id: string, g: ErrorGroupRow): string {
  const header = {
    id,
    title: `Fix ${g.title}`.slice(0, 120),
    milestone: 'Fixes',
    type: 'fix',
    error: g.id,
    touches: {},
    doneWhen: ['pnpm verify'],
  };
  const frames = topFrames(g.stack ?? undefined);
  const release = (r: string | null) => (r ? ` (release ${r})` : '');
  const lines = [
    '## Goal',
    '',
    `Stop the error "${g.title}" from happening, with a test that fails without the fix.`,
    '',
    '## What failed',
    '',
    `- **Error:** ${g.title}`,
    `- **Where:** ${g.where ?? 'not recorded'} (${g.source})`,
    `- **How often:** ${g.count} time${g.count === 1 ? '' : 's'}, last at ${iso(g.last_seen_at)}${release(g.last_release)}`,
    `- **Since:** ${iso(g.first_seen_at)}${release(g.first_release)}`,
    `- **Status:** ${g.status}; the group is ${g.id} (Operations › Errors in the admin console)`,
    ...(g.request_id ? [`- **Latest request:** ${g.request_id} (its log lines carry it)`] : []),
    ...(frames.length ? ['', '## Where in the code', '', ...frames.map((f) => `- \`${f}\``)] : []),
  ];
  return `---\n${stringify(header, { lineWidth: 0 })}---\n\n${lines.join('\n')}\n`;
}

/** The slug a title gives a change's file name. */
const slugOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
    .replace(/-$/, '') || 'error';

/** Write the fix change for the group at `plan/changes/C-<next>-fix-<slug>.md`, once per group. */
export async function changeFromError(
  root: string,
  em: EntityManager,
  group: string,
): Promise<FromErrorResult> {
  const g = await readErrorGroup(em, group);
  const dir = join(root, 'plan', 'changes');
  const names = existsSync(dir) ? (await readdir(dir)).filter((n) => n.endsWith('.md')) : [];
  for (const name of names) {
    const text = await readFile(join(dir, name), 'utf8');
    if (new RegExp(`^error: ${g.id}$`, 'm').test(text))
      return {
        ok: true,
        id: name.split('-', 2).join('-'),
        file: `plan/changes/${name}`,
        existed: true,
      };
  }
  const last = Math.max(0, ...names.map((n) => Number(/^C-(\d+)-/.exec(n)?.[1] ?? 0)));
  const id = `C-${String(last + 1).padStart(3, '0')}`;
  const name = `${id}-fix-${slugOf(g.title.replace(/^[^:]*:\s*/, ''))}.md`;
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, name), fixChangeText(id, g));
  return { ok: true, id, file: `plan/changes/${name}`, existed: false };
}
