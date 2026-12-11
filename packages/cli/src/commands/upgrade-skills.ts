import { cp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { bundledPath, isProductSkill } from '../bundled.ts';
import { type ListChange, writeSkillsList } from './skills-list.ts';

/** BuffCore's skills in a skills folder (`ape-*`); the product's own skills are never listed. */
async function skillsIn(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && isProductSkill(e.name)).map((e) => e.name);
}

/** A skill folder's files and their text, in one string to compare. */
async function textOf(dir: string): Promise<string> {
  const files = (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .sort();
  const texts = await Promise.all(files.map((f) => readFile(f, 'utf8')));
  return files.map((f, i) => `${f.slice(dir.length)}\n${texts[i]}`).join('\n');
}

export interface SkillChanges {
  changed: string[];
  added: string[];
  removed: string[];
}

/**
 * Puts the release's skills (`from`) in the product's `.claude/skills` in place of BuffCore's
 * (`ape-*`), and says which changed, came or went. Skills without the prefix are the product's.
 */
export async function replaceSkills(root: string, from: string): Promise<SkillChanges> {
  const to = join(root, '.claude', 'skills');
  const [release, current] = [await skillsIn(from), await skillsIn(to)];
  const changes: SkillChanges = { changed: [], added: [], removed: [] };
  for (const name of current.filter((n) => !release.includes(n))) {
    await rm(join(to, name), { recursive: true, force: true });
    changes.removed.push(name);
  }
  for (const name of release) {
    const [source, dest] = [join(from, name), join(to, name)];
    if (!current.includes(name)) changes.added.push(name);
    else if ((await textOf(source)) !== (await textOf(dest))) changes.changed.push(name);
    else continue;
    await rm(dest, { recursive: true, force: true });
    await cp(source, dest, { recursive: true });
  }
  return changes;
}

/**
 * Copies BuffCore's skills in the product's `.claude/skills` (the source) to `.agents/skills`, the
 * folder other agents load skills from: a byte-equal copy of each, a copy whose skill is gone
 * removed. The product's own skills are never touched. Returns the copies it wrote, by name.
 */
export async function mirrorSkills(root: string): Promise<string[]> {
  const [from, to] = [join(root, '.claude', 'skills'), join(root, '.agents', 'skills')];
  const [source, copies] = [await skillsIn(from), await skillsIn(to)];
  for (const name of copies.filter((n) => !source.includes(n)))
    await rm(join(to, name), { recursive: true, force: true });
  const written: string[] = [];
  for (const name of source) {
    const [skill, copy] = [join(from, name), join(to, name)];
    if (copies.includes(name) && (await textOf(skill)) === (await textOf(copy))) continue;
    await rm(copy, { recursive: true, force: true });
    await cp(skill, copy, { recursive: true });
    written.push(name);
  }
  return written;
}

/** What `upgradeSkills` adds when AGENTS.md's list of the skills (what Codex reads) changed. */
const LISTED: Record<ListChange, string> = {
  added: ' AGENTS.md now lists them.',
  changed: " AGENTS.md's list of them is refreshed.",
  same: '',
};

/**
 * `ape upgrade`'s line on the skills, after replacing them with those of the CLI at `cli` and
 * refreshing the product's AGENTS.md list of them.
 */
export async function upgradeSkills(root: string, cli: string | null): Promise<string> {
  const from = cli ? bundledPath(cli, 'skills') : null;
  if (!from) return 'No skills came with the installed @buffcore/cli: .claude/skills is as it was.';
  const { changed, added, removed } = await replaceSkills(root, from);
  await mirrorSkills(root);
  const said = [
    changed.length ? `changed ${changed.join(', ')}` : '',
    added.length ? `added ${added.join(', ')}` : '',
    removed.length ? `removed ${removed.join(', ')}` : '',
  ].filter(Boolean);
  const skills = said.length
    ? `BuffCore's skills in .claude/skills are the release's: ${said.join('; ')}.`
    : "BuffCore's skills in .claude/skills were already the release's.";
  return skills + LISTED[await writeSkillsList(root)];
}
