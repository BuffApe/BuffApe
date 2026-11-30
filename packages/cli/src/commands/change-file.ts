// The plan's change files (docs/plans/work-model.md): `plan/changes/C-012-sms-inbox.md`, a YAML
// header between `---` lines, then the change in plain words. Status is never written here: it
// follows from git and the checks.
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

const id = z.string().regex(/^C-\d{3,}$/, 'a change id such as C-012');
const names = z.array(z.string().min(1)).default([]);

/** The one schema a change's header follows. */
export const changeHeader = z
  .strictObject({
    id,
    title: z.string().min(1),
    milestone: z.string().min(1),
    /** The name of the journey this change serves, as written in plan/journeys.md. */
    journey: z.string().trim().min(1).optional(),
    // `hosting`: a new service, a bigger size, more copies (`processes`; work-model.md). `refactor`:
    // `--check` also proves the behavior unchanged (change-refactor.ts).
    type: z.enum(['feature', 'fix', 'extension', 'upgrade', 'design', 'hosting', 'refactor']),
    dependsOn: z.array(id).default([]),
    /** A fix written from an error group (`ape change new --from-error`): the group's id. */
    error: z.uuid().optional(),
    touches: z.strictObject({ modules: names, screens: names, tables: names, services: names }),
    /**
     * `noScreens: true`: the change has no screens (an extension, a backend change), so it is coded
     * without an approved prototype. Only this exact line says so; anything else needs the prototype.
     */
    noScreens: z.literal(true).optional(),
    doneIn: z
      .string()
      .regex(/^[0-9a-f]{7,40}$/i)
      .optional(),
    doneWhen: z
      .array(z.string().min(1))
      .min(1, 'at least one check, a command such as pnpm verify'),
  })
  .refine((header) => !header.noScreens || header.touches.screens.length === 0, {
    path: ['noScreens'],
    message: 'a change with no screens cannot list screens under touches',
  })
  .refine((header) => !header.noScreens || header.type !== 'design', {
    path: ['noScreens'],
    message: 'a design change is about the look, so it needs its prototype',
  });

export type ChangeHeader = z.infer<typeof changeHeader>;

/** A change as read: its header, its file (from the product's root), its branch and its words. */
export interface Change extends ChangeHeader {
  file: string;
  branch: string;
  body: string;
}

/** What is wrong with a change file: where, and in which field. */
export interface Problem {
  file: string;
  field: string;
  message: string;
}

/** A change's file is named `<id>-<slug>.md`; its branch is `change/<id>-<slug>`. */
const FILE = /^(C-\d{3,})-[a-z0-9][a-z0-9-]*\.md$/;

/** Read one change file; a problem when its name or header is malformed. */
export function readChange(name: string, text: string): Change | Problem {
  const file = `plan/changes/${name}`;
  const named = FILE.exec(name);
  if (!named)
    return {
      file,
      field: '(file name)',
      message: 'name it <id>-<slug>.md, e.g. C-012-sms-inbox.md',
    };
  const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!front) return { file, field: '(header)', message: 'start with a header between --- lines' };
  let raw: unknown;
  try {
    raw = parse(front[1] as string);
  } catch (error) {
    return { file, field: '(header)', message: (error as Error).message.split('\n')[0] as string };
  }
  const parsed = changeHeader.safeParse(raw ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0] as z.core.$ZodIssue;
    return { file, field: issue.path.join('.') || '(header)', message: issue.message };
  }
  // YAML also reads True and TRUE as booleans; the declaration is the one lowercase word.
  if (parsed.data.noScreens && !/^noScreens:[ \t]*true[ \t]*(?:#.*)?\r?$/m.test(front[1] as string))
    return { file, field: 'noScreens', message: 'write it exactly as noScreens: true' };
  if (parsed.data.id !== named[1])
    return {
      file,
      field: 'id',
      message: `the file names ${named[1]}, the header ${parsed.data.id}`,
    };
  const body = text.slice(front[0].length).trim();
  return { ...parsed.data, file, branch: `change/${name.slice(0, -3)}`, body };
}

/** Every change in `plan/changes/`, in file order, and the problems of those that don't read. */
export async function readChanges(
  root: string,
): Promise<{ changes: Change[]; problems: Problem[] }> {
  const dir = join(root, 'plan', 'changes');
  const changes: Change[] = [];
  const problems: Problem[] = [];
  const files = existsSync(dir) ? (await readdir(dir)).filter((f) => f.endsWith('.md')) : [];
  for (const name of files.sort()) {
    const read = readChange(name, await readFile(join(dir, name), 'utf8'));
    if ('field' in read) problems.push(read);
    else changes.push(read);
  }
  const ids = new Set(changes.map((c) => c.id));
  for (const c of changes) {
    if (changes.filter((o) => o.id === c.id).length > 1)
      problems.push({ file: c.file, field: 'id', message: `${c.id} is used by another file too` });
    for (const dep of c.dependsOn.filter((d) => !ids.has(d)))
      problems.push({
        file: c.file,
        field: 'dependsOn',
        message: `no change ${dep} in plan/changes`,
      });
  }
  return { changes, problems };
}
