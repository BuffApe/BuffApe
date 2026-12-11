// The skills cannot drift from the code: every path, `ape` command and `@buffcore/*` symbol a
// skill names must exist. Three rules, each reading the backticked spans of a skill's lines:
// - a path under `apps/`, `packages/` or `docs/` exists in BuffCore, in the product template
//   (`ape create`'s files), in its reference module (`--example`'s) or in the playground. Paths
//   inside a module or an app (`locales/en.ts`) and placeholders (`<key>`, `…`, `*`) are not
//   checked.
// - `ape <command> [<subcommand>]` is a command of the CLI (read from main.ts's program).
// - "`symbol` from `@buffcore/<entry>`": the entry exports the symbol.
// - on a line that names `ape mcp`, each backticked snake_case name (`design_check`) is its tool.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Command } from 'commander';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isProductSkill } from './bundled.ts';
import { copyProblems } from './commands/check-skills.ts';
import { create } from './commands/create.ts';
import { MCP_TOOLS } from './commands/mcp.ts';
import { descriptionOf, LIST_END, LIST_START, skillPath } from './commands/skills-list.ts';

const cli = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(cli, '..', '..');
const skillsDir = join(repo, '.claude', 'skills');

// main.ts builds the program and parses the command line; here it only builds it.
const built = vi.hoisted(() => ({ programs: [] as Command[] }));
vi.mock('commander', async (actual) => {
  const real = await actual<typeof import('commander')>();
  class Recorded extends real.Command {
    constructor(name?: string) {
      super(name);
      built.programs.push(this);
    }
    override async parseAsync() {
      return this;
    }
  }
  return { ...real, Command: Recorded };
});

/** One problem: where, and what is missing. */
type Problem = string;

// ─── Paths ───────────────────────────────────────────────────────────────────────────────────────

const BASES = [
  repo,
  join(cli, 'templates', 'product'),
  join(cli, 'templates', 'example'),
  join(repo, 'apps', 'playground'),
];
const CHECKED = /^(apps|packages|docs)\/[\w./-]*$/;
const PLACEHOLDER = /[<>…*{}]/;

function pathProblem(span: string): string | null {
  if (!CHECKED.test(span) || PLACEHOLDER.test(span)) return null;
  return BASES.some((base) => existsSync(join(base, span))) ? null : `no path ${span}`;
}

// ─── Commands ────────────────────────────────────────────────────────────────────────────────────

/** The words after `ape` name a command, and a subcommand when that command has them. */
function commandProblem(program: Command, span: string): string | null {
  const words = span
    .match(/(?:^|\s)ape((?:\s+[a-z][\w-]*)+)/)?.[1]
    ?.trim()
    .split(/\s+/);
  if (!words) return null;
  let command = program;
  for (const word of words) {
    if (command.commands.length === 0) break; // the rest are arguments
    const next = command.commands.find((c) => c.name() === word);
    if (!next) return `no command ape ${words.slice(0, words.indexOf(word) + 1).join(' ')}`;
    command = next;
  }
  return null;
}

// ─── ape mcp's tools ─────────────────────────────────────────────────────────────────────────────

/** On a line that names `ape mcp`, a snake_case span is one of its tools. */
function toolProblems(line: string, tools: readonly string[] = MCP_TOOLS): string[] {
  if (!line.includes('`ape mcp`')) return [];
  return [...line.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)]
    .map((m) => m[1] as string)
    .filter((name) => !tools.includes(name))
    .map((name) => `no ape mcp tool ${name}`);
}

// ─── Symbols ─────────────────────────────────────────────────────────────────────────────────────

/** Each @buffcore package's folder and exports map, by name. */
const packages = new Map<string, { dir: string; exports: Record<string, unknown> }>();
for (const name of readdirSync(join(repo, 'packages'))) {
  const file = join(repo, 'packages', name, 'package.json');
  if (!existsSync(file)) continue;
  const json = JSON.parse(readFileSync(file, 'utf8'));
  packages.set(json.name, { dir: join(repo, 'packages', name), exports: json.exports ?? {} });
}

/** The file an entry such as `@buffcore/modules/ops` resolves to. */
function entryFile(entry: string): string | null {
  const [scope, name, ...rest] = entry.split('/');
  const pkg = packages.get(`${scope}/${name}`);
  const target = pkg?.exports[rest.length ? `./${rest.join('/')}` : '.'];
  const file = typeof target === 'string' ? target : null;
  return pkg && file ? join(pkg.dir, file) : null;
}

/** The names a module exports, following `export * from './…'`. */
function exportsOf(file: string): Set<string> {
  const text = readFileSync(file, 'utf8');
  const names = new Set<string>();
  const declared =
    /export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|class|interface|type|enum)\s+([\w$]+)/g;
  for (const m of text.matchAll(declared)) names.add(m[1] as string);
  for (const m of text.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g))
    for (const part of (m[1] as string).split(','))
      names.add(
        part
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)
          .pop() ?? '',
      );
  for (const m of text.matchAll(/export\s+\*\s+from\s+['"](\.[^'"]+)['"]/g))
    for (const name of exportsOf(join(dirname(file), m[1] as string))) names.add(name);
  return names;
}

/** "`a` and `b(…)` from `@buffcore/x`": each symbol named, with the entry. */
function symbolsFrom(line: string): { symbol: string; entry: string }[] {
  const found: { symbol: string; entry: string }[] = [];
  const named = /((?:`[^`]+`\s*(?:,|and|or|\/)?\s*)+)from\s+`(@buffcore\/[\w/-]+)`/g;
  for (const m of line.matchAll(named)) {
    for (const span of (m[1] as string).match(/`[^`]+`/g) ?? []) {
      // `tools: actionTools(ctx, …)` names actionTools: the last name before a bracket.
      const symbol = span
        .slice(1, -1)
        .split(/[({<[]/)[0]
        ?.match(/([\w$]+)\s*$/)?.[1];
      if (symbol) found.push({ symbol, entry: m[2] as string });
    }
  }
  return found;
}

function symbolProblem(symbol: string, entry: string): string | null {
  const file = entryFile(entry);
  if (!file) return `no entry ${entry}`;
  return exportsOf(file).has(symbol) ? null : `${entry} does not export ${symbol}`;
}

// ─── The test ────────────────────────────────────────────────────────────────────────────────────

/** Every problem in the skills, as `skill:line: what`. */
function skillProblems(program: Command, dir = skillsDir): Problem[] {
  const problems: Problem[] = [];
  for (const skill of readdirSync(dir).sort()) {
    // The skill and the references it points into: moved text stays checked.
    const refs = join(dir, skill, 'references');
    const files = [
      'SKILL.md',
      ...(existsSync(refs) ? readdirSync(refs, { recursive: true, encoding: 'utf8' }) : [])
        .filter((f) => f.endsWith('.md'))
        .map((f) => `references/${f.replaceAll('\\', '/')}`),
    ];
    for (const file of files) {
      const where = file === 'SKILL.md' ? skill : `${skill}/${file}`;
      const lines = readFileSync(join(dir, skill, file), 'utf8').split(/\r?\n/);
      lines.forEach((line, i) => {
        const at = (what: string | null) => what && problems.push(`${where}:${i + 1}: ${what}`);
        for (const span of line.match(/`[^`\n]+`/g) ?? []) {
          at(pathProblem(span.slice(1, -1)));
          at(commandProblem(program, span.slice(1, -1)));
        }
        for (const { symbol, entry } of symbolsFrom(line)) at(symbolProblem(symbol, entry));
        for (const problem of toolProblems(line)) at(problem);
      });
    }
  }
  return problems;
}

// ─── Front matter: the same file for Claude Code, Codex and OpenCode ─────────────────────────────

/** Codex and OpenCode need a `name` (OpenCode: matching the folder, lowercase words and single
 *  dashes) and a `description` of 1 to 1024 characters; Claude Code needs the description. */
function frontMatterProblems(dir = skillsDir): Problem[] {
  const problems: Problem[] = [];
  for (const skill of readdirSync(dir).sort()) {
    const text = readFileSync(join(dir, skill, 'SKILL.md'), 'utf8');
    const name = text.match(/^---\r?\n(?:[\s\S]*?\r?\n)?name:\s*(\S+)\s*\r?\n/)?.[1];
    if (name !== skill) problems.push(`${skill}: name is ${name ?? 'missing'}, not the folder's`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(skill) || skill.length > 64)
      problems.push(`${skill}: not a name OpenCode accepts`);
    const description = descriptionOf(text);
    if (description.length < 1 || description.length > 1024)
      problems.push(`${skill}: description is ${description.length} characters, not 1 to 1024`);
  }
  return problems;
}

// ─── The list in a product's AGENTS.md ───────────────────────────────────────────────────────────

/** What is wrong with the skills a product's AGENTS.md lists: a skill missing from the list, a
 *  list entry with no skill, a path that is not the skill's file. */
function listProblems(root: string): Problem[] {
  const block = readFileSync(join(root, 'AGENTS.md'), 'utf8').match(
    new RegExp(`${LIST_START}([\\s\\S]*?)${LIST_END}`),
  )?.[1];
  if (block === undefined) return ['AGENTS.md has no skills list'];
  const listed = [...block.matchAll(/^- `([^`]+)`:.*\(`([^`]+)`\)\s*$/gm)];
  const have = readdirSync(join(root, '.claude', 'skills')).filter(isProductSkill);
  const problems: Problem[] = [];
  for (const name of have)
    if (!listed.some((entry) => entry[1] === name)) problems.push(`${name} is not in the list`);
  for (const [, name = '', path = ''] of listed) {
    if (!have.includes(name)) problems.push(`the list names ${name}, which is not a skill`);
    else if (path !== skillPath(name) || !existsSync(join(root, path)))
      problems.push(`${name}: ${path} is not its file`);
  }
  return problems;
}

/** A product made by `ape create`, in a folder that is removed after the test. */
async function createdProduct(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'ape-skills-'));
  made.push(root);
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  await create('demo', { here: true });
  cwd.mockRestore();
  return root;
}

const made: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the skills', () => {
  it('asks the owner to confirm the read-back before planning or writing journeys', () => {
    const plan = readFileSync(join(skillsDir, 'ape-plan-change', 'SKILL.md'), 'utf8');
    expect(plan).toContain('`Read-back` in `plan/brief.md`');
    expect(plan).toMatch(
      /wait for the owner to confirm or correct it before\s+drafting the roadmap, changes or journeys/i,
    );
    expect(plan).toContain('`Owner confirmation`');
  });

  it.each([
    '.claude/skills/ape-plan-change/SKILL.md',
    '.claude/skills/ape-prototype/SKILL.md',
    'packages/cli/templates/product/plan/journeys.md',
    'docs/PROCESS.md',
  ])('starts journeys from a normal day in %s', (file) => {
    const text = readFileSync(join(repo, file), 'utf8');
    expect(text).toContain('normal day');
    expect(text).toContain('8:00, a customer calls');
  });

  it('ships plan/not-this.md in the product template, with an example that is only a comment', () => {
    const text = readFileSync(
      join(repo, 'packages/cli/templates/product/plan/not-this.md'),
      'utf8',
    );
    expect(text).toMatch(/^# Not this project\n/);
    expect(text).toContain('Agents read this and quote a line when a request conflicts.');
    expect(text).toContain('<!-- - No advertising -->');
    expect(text.replace(/<!--[\s\S]*?-->/g, '')).not.toMatch(/^\s*[-*]\s/m);
  });

  it('name only paths, ape commands and @buffcore symbols that exist', async () => {
    await import('./main.ts');
    const program = built.programs[0] as Command;
    expect(program.name()).toBe('ape');
    expect(skillProblems(program)).toEqual([]);
  }, 60_000);

  it('catch a path, a command and a symbol that do not exist', async () => {
    await import('./main.ts');
    const program = built.programs[0] as Command;
    const line =
      'See `packages/nowhere/x.ts`, run `pnpm ape migrate sideways`, use `notThere()` from `@buffcore/server`.';
    expect(pathProblem('packages/nowhere/x.ts')).toBe('no path packages/nowhere/x.ts');
    expect(pathProblem('apps/api/src/modules/<key>/')).toBeNull();
    expect(commandProblem(program, 'pnpm ape migrate sideways')).toBe(
      'no command ape migrate sideways',
    );
    expect(commandProblem(program, 'pnpm ape enable generation')).toBeNull();
    expect(symbolsFrom(line)).toEqual([{ symbol: 'notThere', entry: '@buffcore/server' }]);
    expect(symbolProblem('notThere', '@buffcore/server')).toBe(
      '@buffcore/server does not export notThere',
    );
    expect(symbolProblem('defineModule', '@buffcore/server')).toBeNull();
    expect(toolProblems('The `ape mcp` tools `design_check` and `design_redo`.')).toEqual([
      'no ape mcp tool design_redo',
    ]);
    expect(toolProblems('The table `sms_message`.')).toEqual([]);
  }, 60_000);

  it('have the front matter each agent needs: a name that is the folder, and a description', () => {
    expect(frontMatterProblems()).toEqual([]);
  });

  it('catch a skill whose name is not its folder, is not a valid name, or has no description', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ape-skills-front-'));
    made.push(dir);
    const write = (folder: string, text: string) => {
      mkdirSync(join(dir, folder), { recursive: true });
      writeFileSync(join(dir, folder, 'SKILL.md'), text);
    };
    write('ape-ok', '---\nname: ape-ok\ndescription: "Fine."\n---\n');
    write('ape-moved', '---\nname: ape-other\ndescription: "Fine."\n---\n');
    write('Ape_Bad', '---\nname: Ape_Bad\ndescription: "Fine."\n---\n');
    write('ape-bare', '---\nname: ape-bare\n---\n');
    expect(frontMatterProblems(dir)).toEqual([
      'Ape_Bad: not a name OpenCode accepts',
      'ape-bare: description is 0 characters, not 1 to 1024',
      "ape-moved: name is ape-other, not the folder's",
    ]);
  });
});

describe('the skills a product gets', () => {
  it("sit in .claude/skills, where Claude Code and OpenCode load them, and are all listed in the product's AGENTS.md for Codex", async () => {
    const root = await createdProduct();
    const given = readdirSync(join(root, '.claude', 'skills')).sort();
    expect(given).toEqual(readdirSync(skillsDir).filter(isProductSkill).sort());
    expect(listProblems(root)).toEqual([]);
    // A byte-equal copy of each in .agents/skills, for the agents that load that folder.
    expect(readdirSync(join(root, '.agents', 'skills')).sort()).toEqual(given);
    for (const name of given)
      expect(readFileSync(join(root, '.agents', 'skills', name, 'SKILL.md'))).toEqual(
        readFileSync(join(root, '.claude', 'skills', name, 'SKILL.md')),
      );
    expect(copyProblems(root)).toEqual([]);
  }, 30_000);

  it('are checked: a skill missing from the list, an entry with no skill and a wrong path are found', async () => {
    const root = await createdProduct();
    const file = join(root, 'AGENTS.md');
    const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
    const line = (name: string) =>
      text.split('\n').find((l) => l.startsWith(`- \`${name}\``)) ?? '';
    expect(line('ape-migration')).not.toBe('');

    writeFileSync(file, text.replace(`${line('ape-migration')}\n`, ''));
    expect(listProblems(root)).toEqual(['ape-migration is not in the list']);

    writeFileSync(
      file,
      text.replace(
        LIST_END,
        `- \`ape-ghost\`: Not a skill. (\`.claude/skills/ape-ghost/SKILL.md\`)\n${LIST_END}`,
      ),
    );
    expect(listProblems(root)).toEqual(['the list names ape-ghost, which is not a skill']);

    writeFileSync(
      file,
      text.replace('.claude/skills/ape-migration/SKILL.md', '.claude/skills/ape-migration/OLD.md'),
    );
    expect(listProblems(root)).toEqual([
      'ape-migration: .claude/skills/ape-migration/OLD.md is not its file',
    ]);

    writeFileSync(file, text.replace(LIST_START, ''));
    expect(listProblems(root)).toEqual(['AGENTS.md has no skills list']);
  }, 30_000);
});
