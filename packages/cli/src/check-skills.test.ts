import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkSkills,
  copyProblems,
  DESCRIPTION_LIMIT,
  DIAGNOSE_GATES,
  LONG_SKILLS,
  PERSON_STARTED,
  ROUND_WORDING,
  SKILL_LIMIT,
  skillsProblems,
} from './commands/check-skills.ts';
import { descriptionOf } from './commands/skills-list.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const skills = join(repo, '.claude', 'skills');
const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A copy of BuffCore's skills to break one rule at a time. */
function copy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ape-check-skills-'));
  made.push(dir);
  cpSync(skills, dir, { recursive: true });
  return dir;
}
const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8');
function put(dir: string, file: string, text: string) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}

describe('ape check skills', () => {
  it("passes on BuffCore's own skills", () => {
    expect(skillsProblems(skills)).toEqual([]);
  });

  it('holds every ape-* description to the trigger form and the length limit', () => {
    const dir = copy();
    const file = 'ape-migration/SKILL.md';
    const text = read(dir, file);
    expect(descriptionOf(text)).toMatch(/^[^\n]+\. Use when [^\n]+\.$/);
    put(dir, file, text.replace(/^description: .*$/m, 'description: "Create or change tables."'));
    expect(skillsProblems(dir)).toEqual([
      'ape-migration: the description is not in trigger form ("<what it is>. Use when <case>, <case>.")',
    ]);
    const long = `Tables. Use when ${'changing tables, '.repeat(20)}or more.`;
    put(dir, file, text.replace(/^description: .*$/m, `description: "${long}"`));
    expect(skillsProblems(dir)).toEqual([
      `ape-migration: the description is ${long.length} characters, over ${DESCRIPTION_LIMIT}`,
    ]);
  });

  // ape-release is this repository’s own and isn’t in the published source, so the published
  // tree checks only the person-started skills it ships.
  const shipped = PERSON_STARTED.filter((skill) => existsSync(join(skills, skill, 'SKILL.md')));
  it.each(shipped)('needs %s marked so the model never starts it', (skill) => {
    const dir = copy();
    const file = `${skill}/SKILL.md`;
    expect(read(dir, file)).toMatch(/^disable-model-invocation: true$/m);
    put(dir, file, read(dir, file).replace('disable-model-invocation: true\n', ''));
    expect(skillsProblems(dir)).toEqual([
      `${skill}: a person starts it, so its front matter needs disable-model-invocation: true`,
    ]);
  });

  it.each(LONG_SKILLS)('keeps %s under the size limit with its references resolving', (skill) => {
    const dir = copy();
    const file = `${skill}/SKILL.md`;
    const text = read(dir, file);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(SKILL_LIMIT);
    put(dir, file, `${text}\n${'x'.repeat(SKILL_LIMIT)}\n`);
    expect(skillsProblems(dir)).toEqual([
      expect.stringMatching(new RegExp(`^${skill}: SKILL.md is \\d+ bytes, over ${SKILL_LIMIT}`)),
    ]);
    put(dir, file, `${text}\nSee \`references/gone.md\`.\n`);
    expect(skillsProblems(dir)).toEqual([
      `${skill}: SKILL.md points at references/gone.md, which does not exist`,
    ]);
    put(dir, file, text);
    put(dir, `${skill}/references/stray.md`, '# Stray\n');
    expect(skillsProblems(dir)).toEqual([
      `${skill}: references/stray.md is in references/ but SKILL.md never points at it`,
    ]);
  });

  it('needs ape-diagnose with its six gates and the error tools', () => {
    const dir = copy();
    const text = read(dir, 'ape-diagnose/SKILL.md');
    for (const gate of DIAGNOSE_GATES) expect(text).toContain(gate);
    put(dir, 'ape-diagnose/SKILL.md', text.replace('Cut the case down', 'Shrink it'));
    expect(skillsProblems(dir)).toEqual(['ape-diagnose: the gate "Cut the case down" is missing']);
    rmSync(join(dir, 'ape-diagnose'), { recursive: true });
    expect(skillsProblems(dir)).toEqual(['ape-diagnose is missing']);
  });

  it('needs questions in rounds in ape-plan-change and in every skill that asks the owner', () => {
    const dir = copy();
    const plan = read(dir, 'ape-plan-change/SKILL.md');
    for (const words of ROUND_WORDING) expect(plan).toContain(words);
    put(dir, 'ape-plan-change/SKILL.md', plan.replace(ROUND_WORDING[0] as string, 'ask'));
    expect(skillsProblems(dir)).toEqual([
      `ape-plan-change: the question-round wording "${ROUND_WORDING[0]}" is missing`,
    ]);
    put(dir, 'ape-plan-change/SKILL.md', plan);
    const asks = read(dir, 'ape-migration/SKILL.md');
    put(dir, 'ape-migration/SKILL.md', `${asks}\nAsk the owner which table to keep.\n`);
    expect(skillsProblems(dir)).toEqual([
      'ape-migration: it has the agent ask the owner, but never says to ask in rounds',
    ]);
    put(dir, 'ape-migration/SKILL.md', `${asks}\nCheck with the founder before dropping it.\n`);
    expect(skillsProblems(dir)).toEqual([
      'ape-migration: it has the agent ask the owner, but never says to ask in rounds',
    ]);
  });

  it('follows Markdown links into references/ as well as backticked paths', () => {
    const dir = copy();
    const file = 'ape-critique/SKILL.md';
    const text = read(dir, file);
    put(dir, file, `${text}\nSee [the gone part](references/gone.md#top).\n`);
    expect(skillsProblems(dir)).toEqual([
      'ape-critique: SKILL.md points at references/gone.md, which does not exist',
    ]);
    put(dir, file, `${text}\nSee [the extra part](./references/extra.md).\n`);
    put(dir, 'ape-critique/references/extra.md', '# Extra\n');
    expect(skillsProblems(dir)).toEqual([]);
  });

  it('measures a long skill the same with CRLF line ends', () => {
    const dir = copy();
    const file = 'ape-plan-change/SKILL.md';
    put(dir, file, read(dir, file).replace(/\r?\n/g, '\r\n'));
    expect(skillsProblems(dir)).toEqual([]);
  });

  it.each([
    ['ape-deploy', 'phone builds'],
    ['ape-upgrade', 'notes'],
  ])('lets an agent read %s by path for the work it does alone', (skill, work) => {
    const text = read(skills, `${skill}/SKILL.md`);
    expect(descriptionOf(text)).toContain(work);
    expect(descriptionOf(text)).toContain('read it by path');
    expect(text).toContain(`\`.claude/skills/${skill}/SKILL.md\``);
  });

  it("needs a byte-equal copy of each of a product's skills in .agents/skills, and no stray one", () => {
    const root = mkdtempSync(join(tmpdir(), 'ape-check-copies-'));
    made.push(root);
    for (const folder of ['.claude', '.agents']) {
      for (const name of ['ape-migration', 'ape-prototype'])
        cpSync(join(skills, name), join(root, folder, 'skills', name), { recursive: true });
      put(root, `${folder}/skills/our-own/SKILL.md`, `${folder}'s own`);
    }
    expect(copyProblems(root)).toEqual([]);

    const copy = '.agents/skills/ape-migration/SKILL.md';
    put(root, copy, `${read(root, copy)} `);
    expect(copyProblems(root)).toEqual([expect.stringContaining('ape-migration: its copy')]);
    cpSync(join(skills, 'ape-migration'), join(root, '.agents', 'skills', 'ape-migration'), {
      recursive: true,
    });
    put(root, '.agents/skills/ape-prototype/references/extra.md', 'not in the source');
    expect(copyProblems(root)).toEqual([expect.stringContaining('ape-prototype: its copy')]);

    rmSync(join(root, '.agents', 'skills', 'ape-prototype'), { recursive: true });
    expect(copyProblems(root)).toEqual([
      expect.stringContaining('ape-prototype: .agents/skills has no copy'),
    ]);
    cpSync(join(skills, 'ape-prototype'), join(root, '.agents', 'skills', 'ape-prototype'), {
      recursive: true,
    });
    put(root, '.agents/skills/ape-gone/SKILL.md', 'a copy whose skill is gone');
    expect(copyProblems(root)).toEqual([
      expect.stringContaining('ape-gone: .agents/skills has a copy'),
    ]);
  });

  it("checks a product's copies when run from its root, and not from a root with no buffcore.config.ts", () => {
    const root = mkdtempSync(join(tmpdir(), 'ape-check-root-'));
    made.push(root);
    for (const folder of ['.claude', '.agents'])
      for (const name of ['ape-migration', 'ape-diagnose'])
        cpSync(join(skills, name), join(root, folder, 'skills', name), { recursive: true });
    const copy = '.agents/skills/ape-migration/SKILL.md';
    put(root, copy, `${read(root, copy)} `);
    const run = () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      const before = process.exitCode;
      process.exitCode = undefined;
      checkSkills(root);
      const result = { code: process.exitCode, said: errors.mock.calls.flat().join('\n') };
      process.exitCode = before;
      errors.mockRestore();
      return result;
    };

    put(root, 'buffcore.config.ts', 'export default {};\n');
    const product = run();
    expect(product.code).toBe(1);
    expect(product.said).toMatch(/^ape-migration: its copy in \.agents\/skills differs/);
    expect(product.said.split('\n')).toHaveLength(1);

    rmSync(join(root, 'buffcore.config.ts'));
    expect(run()).toEqual({ code: undefined, said: '' });
  });
});
