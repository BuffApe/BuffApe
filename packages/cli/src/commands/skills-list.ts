import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isProductSkill } from '../bundled.ts';

/**
 * Skills live as plain Markdown in `.claude/skills/<name>/SKILL.md`: Claude Code and OpenCode
 * load that folder by name. `ape create` and `ape upgrade` copy BuffCore's to `.agents/skills/`, the
 * folder other agents load; a product's `AGENTS.md` also lists them with their paths, so any agent
 * can open the file. The list sits between two marker lines, written by `ape create` and
 * refreshed by `ape upgrade`; the rest of the file is the product's.
 */
export const LIST_START = '<!-- ape:skills -->';
export const LIST_END = '<!-- /ape:skills -->';

export const skillPath = (name: string) => `.claude/skills/${name}/SKILL.md`;

const INTRO = [
  '## Skills',
  '',
  'A skill is a plain Markdown file, `.claude/skills/<name>/SKILL.md`, with the steps for one kind of job. When your task matches one below, read it first and follow it. Claude Code and OpenCode load these by name from that folder, and agents that load `.agents/skills/` find a byte-equal copy there; for any other agent this list is how they are found.',
  '',
  "This block is BuffCore's: `ape create` writes it and `ape upgrade` refreshes it, so keep your edits outside the markers. List the product's own skills (names without the `ape-` prefix) after it.",
  '',
];

/** The `description` in a SKILL.md's front matter: quoted or plain, on one line or folded. */
export function descriptionOf(text: string): string {
  const lines = (text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '').split('\n');
  const at = lines.findIndex((line) => line.startsWith('description:'));
  if (at < 0) return '';
  const rest: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (!/^\s+\S/.test(line)) break;
    rest.push(line.trim());
  }
  const first = (lines[at] as string).slice('description:'.length).trim();
  const value = (/^[>|][+-]?$/.test(first) ? rest : [first, ...rest]).join(' ');
  if (/^".*"$/.test(value)) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  return /^'.*'$/.test(value) ? value.slice(1, -1).replaceAll("''", "'") : value;
}

/** BuffCore's skills in a product's `.claude/skills` (the `ape-*` folders with a SKILL.md), by name. */
async function skillsIn(root: string): Promise<{ name: string; description: string }[]> {
  const dir = join(root, '.claude', 'skills');
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const names = entries.filter((e) => e.isDirectory() && isProductSkill(e.name)).map((e) => e.name);
  const found = await Promise.all(
    names.sort().map(async (name) => {
      const text = await readFile(join(dir, name, 'SKILL.md'), 'utf8').catch(() => null);
      return text === null ? null : { name, description: descriptionOf(text) };
    }),
  );
  return found.filter((skill) => skill !== null);
}

/** The block for these skills: the markers and what sits between them, with `\n` line ends. */
export function skillsBlock(skills: readonly { name: string; description: string }[]): string {
  const items = skills.map(
    ({ name, description }) =>
      `- \`${name}\`: ${description ? `${description} ` : ''}(\`${skillPath(name)}\`)`,
  );
  return [LIST_START, ...INTRO, ...items, LIST_END].join('\n');
}

/**
 * `agents` (the text of AGENTS.md, or null when there is none) with the block set: replaced where
 * its markers are, else added at the end. Line ends stay as the file has them.
 */
export function setSkillsBlock(agents: string | null, block: string): string {
  const eol = agents?.includes('\r\n') ? '\r\n' : '\n';
  const text = block.replaceAll('\n', eol);
  if (agents === null) return text + eol;
  const start = agents.indexOf(LIST_START);
  const end = agents.indexOf(LIST_END, start + 1);
  if (start >= 0 && end > start)
    return agents.slice(0, start) + text + agents.slice(end + LIST_END.length);
  return agents.replace(/\s*$/, '') + eol + eol + text + eol;
}

/** What `writeSkillsList` did to AGENTS.md. */
export type ListChange = 'added' | 'changed' | 'same';

/** Lists the `ape-*` skills now in the product's `.claude/skills` in its AGENTS.md. */
export async function writeSkillsList(root: string): Promise<ListChange> {
  const file = join(root, 'AGENTS.md');
  const before = await readFile(file, 'utf8').catch(() => null);
  const after = setSkillsBlock(before, skillsBlock(await skillsIn(root)));
  if (after === before) return 'same';
  await writeFile(file, after);
  return before?.includes(LIST_START) ? 'changed' : 'added';
}
