// `ape design check [--json]`: a static read of the screens, `design/components/` and the design
// contract (`design/DESIGN.md`, `design/manifest.json`). It fails on raw colors, fonts and sizes,
// on a component drawn from outside the design system, on a component of the product's own with no
// showcase scene, and on a contract that is missing, thin or out of date.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findRoot } from '../../project.ts';
import { printJson } from '../json.ts';
import { contractSizeWarnings } from './contract-size.ts';
import { journeyRoleWarnings } from './journey-roles.ts';
import { missingReferences } from './references.ts';
import { type DesignProblem, outsideComponents, rawValues } from './rules.ts';
import {
  componentFiles,
  componentName,
  fontFiles,
  fromRoot,
  isShowcaseFile,
  loadShowcase,
  loadTheme,
  screenFiles,
} from './sources.ts';
import { starterBrand } from './starter.ts';
import { designState } from './state.ts';
import { screenTells, themeFonts, unloadedFonts } from './tells.ts';
import { hintLines } from './tells-text.ts';
import { themeSources } from './theme-sources.ts';

/** What `ape design check --json` prints (AI_NATIVE.md). */
export interface DesignCheckResult {
  ok: boolean;
  /** The design system's hash: its resolved tokens and its components' sources. */
  hash: string;
  /** The files the check reads, from the product's root. */
  files: string[];
  /** The product's own components, by name. */
  components: string[];
  problems: DesignProblem[];
  /** Advice that never fails the check: journeys that name no role, a contract grown too big. */
  warnings: string[];
}

const DESIGN = 'design/DESIGN.md';
const MANIFEST = 'design/manifest.json';
const SCHEMA = 'buffcore-design-system/v1';

/** Each component in `design/components/` needs a showcase scene whose view is `<Name>Showcase`. */
async function unshowcased(root: string, files: readonly string[]): Promise<DesignProblem[]> {
  const views = new Set((await loadShowcase(root)).map((s) => s.view));
  return files
    .filter((file) => !views.has(`${componentName(file)}Showcase`))
    .map((file) => ({
      rule: 'showcase',
      file: fromRoot(root, file),
      detail: `no showcase scene: add one to design/showcase.ts whose view is ${componentName(file)}Showcase`,
    }));
}

/** A section the contract must have, named by a keyword in an H2 heading. */
interface Topic {
  label: string;
  inHeading: (heading: string) => boolean;
}

const DONT = /\b(?:don[’'`]?t|don[’'`]?ts|do not)\b/i;
const DONT_ALL = /\b(?:don[’'`]?t|don[’'`]?ts|do not)\b/gi;
const DO = /\bdo(?:[’'`]s)?\b/i;

/** What `design/DESIGN.md` must say: one H2 section each, with a body worth reading. */
const TOPICS: readonly Topic[] = [
  { label: 'direction', inHeading: (h) => /\bdirections?\b/i.test(h) },
  { label: 'voice, tone and character', inHeading: (h) => /\b(?:voices?|tones?)\b/i.test(h) },
  { label: 'color', inHeading: (h) => /\bcolou?rs?\b/i.test(h) },
  { label: 'type and typography', inHeading: (h) => /\b(?:types?|typography)\b/i.test(h) },
  { label: 'components', inHeading: (h) => /\bcomponents?\b/i.test(h) },
  { label: 'layout', inHeading: (h) => /\blayouts?\b/i.test(h) },
  { label: "do's and don'ts", inHeading: (h) => DONT.test(h) && DO.test(h.replace(DONT_ALL, ' ')) },
  { label: 'agents', inHeading: (h) => /\bagents?\b/i.test(h) },
];

interface Section {
  heading: string;
  body: string;
}

/** The contract's H2 sections: each heading and the body running to the next H2. */
function sections(text: string): Section[] {
  const found: Section[] = [];
  for (const line of text.split('\n')) {
    const current = found.at(-1);
    if (line.startsWith('## ')) found.push({ heading: line.slice(3).trim(), body: '' });
    else if (current) current.body += `${line}\n`;
  }
  return found;
}

const bodyLength = (body: string) => body.replace(/\s/g, '').length;

/** `design/DESIGN.md`: the prose the design system is held to. Headings alone don't count. */
async function designDocProblems(root: string): Promise<DesignProblem[]> {
  const path = join(root, DESIGN);
  if (!existsSync(path))
    return [
      {
        rule: 'design',
        file: DESIGN,
        detail: `no design contract: add ${DESIGN} with H2 sections on ${TOPICS.map((t) => t.label).join(', ')}`,
      },
    ];
  const found = sections(await readFile(path, 'utf8'));
  return TOPICS.flatMap((topic): DesignProblem[] => {
    const matches = found.filter((section) => topic.inHeading(section.heading));
    if (matches.length === 0)
      return [{ rule: 'design', file: DESIGN, detail: `add a section on ${topic.label}` }];
    if (matches.some((section) => bodyLength(section.body) >= 40)) return [];
    return [
      {
        rule: 'design',
        file: DESIGN,
        detail: `the ${topic.label} section has no body: write at least 40 non-whitespace characters`,
      },
    ];
  });
}

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

/** The product's `package.json` name, for the manifest's `id`; none when it has no name. */
async function productName(root: string): Promise<string | undefined> {
  try {
    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
      name?: unknown;
    };
    return isText(pkg.name) ? pkg.name : undefined;
  } catch {
    return undefined;
  }
}

/** The manifest's identity and provenance fields. */
function manifestFields(
  manifest: Record<string, unknown>,
  product: string | undefined,
): DesignProblem[] {
  const at = (detail: string): DesignProblem => ({ rule: 'manifest', file: MANIFEST, detail });
  const problems: DesignProblem[] = [];
  if (manifest.schemaVersion !== SCHEMA) problems.push(at(`schemaVersion must be "${SCHEMA}"`));
  if (!isText(manifest.id))
    problems.push(
      at(`id must be a non-empty string${product ? `: the product's name is "${product}"` : ''}`),
    );
  else if (!product)
    problems.push(
      at(`package.json has no name, so id "${manifest.id}" cannot be compared: give it one`),
    );
  else if (manifest.id !== product)
    problems.push(
      at(`id "${manifest.id}" does not match package.json's name "${product}": make them the same`),
    );
  if (!isText(manifest.name)) problems.push(at('name must be a non-empty string'));
  for (const field of ['category', 'description'] as const)
    if (manifest[field] !== undefined && typeof manifest[field] !== 'string')
      problems.push(at(`${field} must be a string when present`));
  const source = manifest.source as Record<string, unknown> | undefined;
  if (
    typeof source !== 'object' ||
    source === null ||
    !isText(source.type) ||
    !isText(source.origin)
  )
    problems.push(at('source must be an object with a non-empty type and origin'));
  return problems;
}

/** The files the manifest declares, and that they exist under `design/`. */
function declaredFileProblems(root: string, manifest: Record<string, unknown>): DesignProblem[] {
  const at = (detail: string): DesignProblem => ({ rule: 'manifest', file: MANIFEST, detail });
  const declared = manifest.files as Record<string, unknown> | undefined;
  if (
    typeof declared !== 'object' ||
    declared === null ||
    declared.design !== 'DESIGN.md' ||
    declared.theme !== 'theme.ts'
  )
    return [at('files must declare { "design": "DESIGN.md", "theme": "theme.ts" }')];
  return ['DESIGN.md', 'theme.ts']
    .filter((name) => !existsSync(join(root, 'design', name)))
    .map((name) => at(`files declares ${name}, but design/${name} is missing`));
}

/** `design/manifest.json`: the design system's machine-readable identity. */
async function manifestProblems(root: string): Promise<DesignProblem[]> {
  const path = join(root, MANIFEST);
  const at = (detail: string): DesignProblem => ({ rule: 'manifest', file: MANIFEST, detail });
  if (!existsSync(path))
    return [
      at(
        'no design manifest: add design/manifest.json with schemaVersion, id, name, source and files',
      ),
    ];
  let data: unknown;
  try {
    data = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    return [at(`not valid JSON (${(error as Error).message}): fix design/manifest.json`)];
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    return [at('the manifest must be a JSON object: wrap its fields in { … }')];
  const manifest = data as Record<string, unknown>;
  return [
    ...manifestFields(manifest, await productName(root)),
    ...declaredFileProblems(root, manifest),
  ];
}

async function designHints(root: string, sources: ReadonlyMap<string, string>): Promise<string[]> {
  try {
    const tells = [...sources].flatMap(([file, text]) => screenTells(file, text));
    const fonts = themeFonts(themeSources(root).files);
    if (fonts.length) {
      const { texts, assets } = await fontFiles(root);
      const extra = await Promise.all(texts.map((file) => readFile(file, 'utf8')));
      tells.push(...unloadedFonts(fonts, [...sources.values(), ...extra], assets));
    }
    tells.push(...(await missingReferences(root)));
    tells.push(...starterBrand(await loadTheme(root)));
    return hintLines(tells);
  } catch {
    // Advice is optional. Drop the entire scan if any of it fails.
    return [];
  }
}

export async function designCheck(
  root: string,
  advise?: (lines: string[]) => void,
): Promise<DesignCheckResult> {
  const state = await designState(root);
  if (!state)
    throw new Error(
      'No design/theme.ts here: the design system lives in design/ (the ape-design-system skill).',
    );
  const own = await componentFiles(root);
  const scanned = [...(await screenFiles(root)), ...own];
  const problems: DesignProblem[] = [];
  const sources = new Map<string, string>();
  for (const path of scanned) {
    const text = await readFile(path, 'utf8');
    const file = fromRoot(root, path);
    problems.push(...rawValues(file, text), ...outsideComponents(file, text));
    if (advise) sources.set(file, text);
  }
  const components = own.filter((f) => !isShowcaseFile(f) && /\.tsx$/.test(f));
  problems.push(
    ...(await unshowcased(root, components)),
    ...(await designDocProblems(root)),
    ...(await manifestProblems(root)),
  );
  if (advise) advise(await designHints(root, sources));
  return {
    ok: problems.length === 0,
    hash: state.hash,
    files: [...scanned.map((f) => fromRoot(root, f)), DESIGN, MANIFEST],
    components: components.map(componentName),
    problems,
    warnings: [...(await journeyRoleWarnings(root)), ...(await contractSizeWarnings(root))],
  };
}

function print(result: DesignCheckResult): void {
  console.log(
    `Read ${result.files.length} file(s): the screens, design/components/ and the design contract (${result.components.length} component(s)).`,
  );
  for (const p of result.problems)
    console.log(`  ${p.rule.padEnd(9)} ${p.file}${p.line ? `:${p.line}` : ''}  ${p.detail}`);
  for (const warning of result.warnings) console.log(warning);
  console.log(
    result.ok
      ? 'The design system holds: no raw colors, fonts or sizes, every component from it, every component showcased, and its design contract in place.'
      : `\n${result.problems.length} problem(s).`,
  );
  console.log(`Design system ${result.hash.slice(0, 12)}`);
}

/** `ape design check [--json]`: exit 0 ok, 1 a problem found, 2 couldn't run. */
export async function check(flags: { json?: boolean }): Promise<void> {
  const work = () =>
    designCheck(findRoot(), (lines) => {
      for (const line of lines) console.log(line);
    });
  if (flags.json) return printJson(work);
  const result = await work();
  print(result);
  if (!result.ok) process.exitCode = 1;
}
