import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createI18n } from '@buffcore/i18n';
import { isProductSkill } from '../bundled.ts';
import { en } from './check-skills.en.ts';
import { es } from './check-skills.es.ts';
import { descriptionOf } from './skills-list.ts';

/**
 * `ape check skills`: BuffCore's `ape-*` skills keep the shape agents rely on. Every session loads
 * each description, so it says what the skill is and when to use it, short. A skill a person starts
 * (it ships, deploys or changes a running product's versions) is never started by the model. The
 * long skills keep what every path needs and point into `references/` for the rest, and those
 * pointers resolve. `ape-diagnose` keeps its six gates, and a skill that has the agent ask the
 * owner asks in rounds.
 */
const messages = createI18n({ catalogs: [{ en, es }] });
export const t = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
    values,
  );

export const DESCRIPTION_LIMIT = 200;
/** "<what it is>. Use when <case>, <case>.": one sentence of what, then the cases. */
const TRIGGER_FORM = /^\S[^\n]*?\. Use when [^\n]+\.$/;
/** Skills a person starts: the model never starts them by itself. */
export const PERSON_STARTED = ['ape-upgrade', 'ape-deploy', 'ape-release'];
/** The four longest skills, kept under the limit by moving branch-only detail to `references/`. */
export const LONG_SKILLS = [
  'ape-prototype',
  'ape-plan-change',
  'ape-critique',
  'ape-design-system',
];
export const SKILL_LIMIT = 13_500;
/** ape-diagnose's six gates, each by the words that name it. */
export const DIAGNOSE_GATES = [
  'A command that fails because of the bug',
  'Cut the case down',
  'Three to five hypotheses that can be proven wrong',
  'Debug logging with one prefix',
  'A regression test that fails before the fix and passes after',
  'Secrets redacted in anything quoted',
  '`recent_errors`',
  '`change_from_error`',
];
/** The words that make a question round, in ape-plan-change. */
export const ROUND_WORDING = [
  'ask every question that is ready to decide in one numbered round',
  'worded so that "yes" accepts it',
  'Look facts up',
];
/** A skill that has the agent ask the owner or the person something. */
const ASKS =
  /\b(?:ask|check with|confirm with)\s+(?:the\s+)?(?:person|owner|founder|user)s?\b|\bask them\b|\bwith the (?:person|owner)\b/i;

const frontMatter = (text: string) =>
  text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';

/** The files under a folder, as paths relative to it with `/`. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'))
    .sort();
}

/**
 * The `references/…` paths a Markdown file points at, relative to the skill's folder: in
 * backticks, or as a Markdown link (`[the comp](references/comp.md#heading)`).
 */
function pointersIn(text: string): string[] {
  const ticked = [...text.matchAll(/`(references\/[^`\s]+)`/g)].map((m) => m[1] as string);
  const linked = [...text.matchAll(/\]\((?:\.\/)?(references\/[^)\s#]+)(?:#[^)\s]*)?\)/g)].map(
    (m) => m[1] as string,
  );
  return [...ticked, ...linked].map((p) => p.replace(/\/$/, ''));
}

/** Problems with the `references/` pointers of one skill: dangling ones, and orphan files. */
function referenceProblems(skill: string, dir: string): string[] {
  const problems: string[] = [];
  const skillText = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  const markdown = [
    'SKILL.md',
    ...filesUnder(join(dir, 'references')).map((f) => `references/${f}`),
  ];
  for (const file of markdown.filter((f) => f.endsWith('.md'))) {
    for (const target of pointersIn(readFileSync(join(dir, file), 'utf8')))
      if (!existsSync(join(dir, target)))
        problems.push(t('skills.pointer', { skill, file, target }));
  }
  const named = pointersIn(skillText);
  for (const file of filesUnder(join(dir, 'references'))) {
    const path = `references/${file}`;
    const reached = named.some((n) => path === n || path.startsWith(`${n}/`));
    if (!reached) problems.push(t('skills.orphan', { skill, file: path }));
  }
  return problems;
}

/** Every problem with the `ape-*` skills in a skills folder (a product's `.claude/skills`). */
export function skillsProblems(skillsDir: string): string[] {
  const problems: string[] = [];
  const names = existsSync(skillsDir)
    ? readdirSync(skillsDir)
        .filter((n) => n.startsWith('ape-') && existsSync(join(skillsDir, n, 'SKILL.md')))
        .sort()
    : [];
  for (const skill of names) {
    const dir = join(skillsDir, skill);
    const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
    const description = descriptionOf(text);
    if (!TRIGGER_FORM.test(description)) problems.push(t('skills.form', { skill }));
    if (description.length > DESCRIPTION_LIMIT)
      problems.push(
        t('skills.length', { skill, length: description.length, limit: DESCRIPTION_LIMIT }),
      );
    const flagged = /^disable-model-invocation:\s*true\s*$/m.test(frontMatter(text));
    if (PERSON_STARTED.includes(skill) && !flagged) problems.push(t('skills.flag', { skill }));
    problems.push(...referenceProblems(skill, dir));
    if (LONG_SKILLS.includes(skill)) {
      // Bytes with `\n` line ends, so a checkout with CRLF measures the same.
      const size = Buffer.byteLength(text.replace(/\r\n/g, '\n'));
      if (size > SKILL_LIMIT) problems.push(t('skills.size', { skill, size, limit: SKILL_LIMIT }));
      if (!pointersIn(text).length) problems.push(t('skills.noReferences', { skill }));
    }
    if (ASKS.test(text) && !/\bin rounds\b/i.test(text))
      problems.push(t('skills.rounds', { skill }));
  }
  if (!names.length) return problems;
  const diagnose = join(skillsDir, 'ape-diagnose', 'SKILL.md');
  if (!existsSync(diagnose)) problems.push(t('skills.missing', { skill: 'ape-diagnose' }));
  else {
    const text = readFileSync(diagnose, 'utf8');
    for (const gate of DIAGNOSE_GATES.filter((g) => !text.includes(g)))
      problems.push(t('skills.gate', { skill: 'ape-diagnose', gate }));
  }
  const plan = join(skillsDir, 'ape-plan-change', 'SKILL.md');
  if (existsSync(plan)) {
    const text = readFileSync(plan, 'utf8');
    for (const words of ROUND_WORDING.filter((w) => !text.includes(w)))
      problems.push(t('skills.roundWording', { skill: 'ape-plan-change', words }));
  }
  return problems;
}

/** A skill folder's files, by path, with their bytes. */
function bytesOf(dir: string): Map<string, Buffer> {
  return new Map(filesUnder(dir).map((file) => [file, readFileSync(join(dir, file))]));
}

/**
 * Problems with a product's copies of BuffCore's skills in `.agents/skills`: each `ape-*` skill in
 * `.claude/skills` (the source) has a byte-equal copy, and no copy outlives its skill.
 */
export function copyProblems(root: string): string[] {
  const [from, to] = [join(root, '.claude', 'skills'), join(root, '.agents', 'skills')];
  const skills = (dir: string) =>
    existsSync(dir)
      ? readdirSync(dir)
          .filter((n) => isProductSkill(n) && existsSync(join(dir, n, 'SKILL.md')))
          .sort()
      : [];
  const [source, copies] = [skills(from), skills(to)];
  const problems: string[] = [];
  for (const skill of source) {
    if (!copies.includes(skill)) {
      problems.push(t('skills.copyMissing', { skill }));
      continue;
    }
    const [a, b] = [bytesOf(join(from, skill)), bytesOf(join(to, skill))];
    const same = a.size === b.size && [...a].every(([file, bytes]) => b.get(file)?.equals(bytes));
    if (!same) problems.push(t('skills.copyDiffers', { skill }));
  }
  for (const skill of copies.filter((n) => !source.includes(n)))
    problems.push(t('skills.copyStray', { skill }));
  return problems;
}

/**
 * Run from a product's root (or BuffCore's): exit 1 with each problem on its own line. A product
 * (a `buffcore.config.ts` at its root) also keeps its copies in `.agents/skills`; BuffCore does not.
 */
export function checkSkills(root = process.cwd()): void {
  const problems = skillsProblems(join(root, '.claude', 'skills'));
  if (existsSync(join(root, 'buffcore.config.ts'))) problems.push(...copyProblems(root));
  if (!problems.length) return;
  console.error(problems.join('\n'));
  process.exitCode = 1;
}
