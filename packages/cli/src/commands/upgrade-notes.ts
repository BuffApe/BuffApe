import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURES } from '@buffcore/config';
import { bundledPath } from '../bundled.ts';
import { inProse, type Tokenized, tokenize } from './prototype/milestone-tokens.ts';
import { compareVersions } from './upgrade-files.ts';

/** One group of upgrade notes: the text under a bold heading (`**Routes**`, `**\`ai\`**`). */
interface Group {
  /** The heading and everything under it, as the changelog has it. */
  text: string;
  /** The features its heading names in backticks; none means the core's, for every product. */
  features: string[];
}

interface Release {
  version: string;
  /** The section's heading, e.g. `v0.6.0 (in progress)`. */
  heading: string;
  groups: Group[];
}

/** The feature keys a heading names in backticks. */
function featuresNamed(heading: string): string[] {
  return [...heading.matchAll(/`([a-z][a-z0-9-]*)`/g)]
    .map((match) => match[1] ?? '')
    .filter((name) => name in FEATURES);
}

const HEADING = /^\*\*.+\*\*\s*$/;

/** The text under `### Upgrade notes` (the form up to v0.6), split at the bold-only heading lines. */
function headingGroups(section: string): Group[] {
  const start = section.search(/^### Upgrade notes\s*$/m);
  if (start < 0) return [];
  const after = section.slice(start).split('\n').slice(1).join('\n');
  const end = after.search(/^### /m);
  const lines = (end < 0 ? after : after.slice(0, end)).trim().split('\n');
  const groups: Group[] = [];
  let current: string[] = [];
  const close = () => {
    const text = current.join('\n').trim();
    // Words before the first heading are for everyone, whatever they mention.
    const heading = current[0] ?? '';
    if (text) groups.push({ text, features: HEADING.test(heading) ? featuresNamed(heading) : [] });
    current = [];
  };
  for (const line of lines) {
    if (HEADING.test(line)) close();
    current.push(line);
  }
  close();
  return groups;
}

/**
 * A `**Upgrade notes** (every product):` or ``**Upgrade notes** (`ai`):`` line (1 is its
 * parentheses), or a `**Upgrade notes:**` line (2) whose items each name their feature.
 * Leading indentation, a list bullet and a numbered-list prefix are allowed.
 */
const NOTES_LINE = /^[ \t]*(?:- |\d+\. )?\*\*Upgrade notes(?:\*\*\s*(?:\(([^)]*)\))?|(:\*\*))/;

/**
 * The items of a `**Upgrade notes:**` group (the form from v0.7.2), a group each: an item that
 * opens with a bold feature (``- **`consent`:** …``) is that feature's; any other is for everyone.
 */
function itemGroups(lines: readonly string[]): Group[] {
  const groups: Group[] = [];
  const body = lines.slice(1);
  const indent = Math.min(...body.filter((line) => line.trim()).map((line) => line.search(/\S/)));
  let item: string[] = [];
  const close = () => {
    const text = item.join('\n').trim();
    const lead = text.match(/^[-*] \*\*(.+?)\*\*/)?.[1] ?? '';
    if (text) groups.push({ text, features: featuresNamed(lead) });
    item = [];
  };
  for (const raw of body) {
    const line = raw.slice(indent);
    if (/^[-*] /.test(line)) close();
    item.push(line);
  }
  close();
  return groups;
}

/**
 * The bold upgrade-notes groups anywhere in a section (the forms from v0.7), each up to the next
 * heading or group. `(every product…)` is the core's; otherwise the features it names.
 */
function boldGroups(section: string): Group[] {
  const groups: Group[] = [];
  let current: string[] | null = null;
  let features: string[] = [];
  let byItem = false;
  let indent = 0;
  const close = () => {
    if (current && byItem) groups.push(...itemGroups(current));
    else if (current) groups.push({ text: current.join('\n').trim(), features });
    current = null;
  };
  for (const line of section.split('\n')) {
    const notes = line.match(NOTES_LINE);
    // Scoped notes end when the surrounding list resumes; per-item notes keep their list.
    if (notes || /^#{2,3} /.test(line) || (!byItem && line.trim() && line.search(/\S/) < indent))
      close();
    if (notes) {
      const scope = notes[1] ?? '';
      features = scope.startsWith('every product') ? [] : featuresNamed(scope);
      byItem = notes[2] !== undefined;
      indent = line.indexOf('**');
      current = [line.slice(indent)];
      continue;
    }
    current?.push(line);
  }
  close();
  return groups;
}

const groupsOf = (section: string): Group[] => [...headingGroups(section), ...boldGroups(section)];

/** Each release section of a changelog, newest release first as written, with its notes in groups. */
export function parseChangelog(text: string): Release[] {
  const releases: Release[] = [];
  for (const section of text.replace(/\r\n/g, '\n').split(/^(?=## )/m)) {
    const head = section.match(/^## (v(\d+\.\d+\.\d+)[^\n]*)/);
    if (head?.[1] && head[2])
      releases.push({ version: head[2], heading: head[1].trim(), groups: groupsOf(section) });
  }
  return releases;
}

/** A group is for a product when its heading names no feature (the core's) or one that is on. */
const isShown = (group: Group, on: readonly string[] | null) =>
  on === null || group.features.length === 0 || group.features.some((f) => on.includes(f));

/**
 * The upgrade notes crossed in going from `from` to `to` (every release above `from`, up to and
 * including `to`), oldest first, for the features that are on (`features` null, when the config
 * does not list them, shows every group). Groups for features that are off are named at the end,
 * so a product sees what it did not get.
 */
export function notesCrossed(
  changelog: string,
  from: string,
  to: string,
  features: readonly string[] | null,
): string {
  const crossed = parseChangelog(changelog)
    .filter((r) => compareVersions(r.version, from) > 0 && compareVersions(r.version, to) <= 0)
    .sort((a, b) => compareVersions(a.version, b.version));
  const shown: string[] = [];
  const left = new Set<string>();
  for (const release of crossed) {
    const groups = release.groups.filter((group) => isShown(group, features));
    for (const group of release.groups.filter((g) => !groups.includes(g)))
      left.add(`${group.features.map((f) => `\`${f}\``).join(', ')} (v${release.version})`);
    if (groups.length > 0)
      shown.push(`## ${release.heading}\n\n${groups.map((g) => g.text).join('\n\n')}`);
  }
  if (shown.length === 0)
    shown.push(`No upgrade notes for the features that are on, from v${from} to v${to}.`);
  if (left.size > 0)
    shown.push(`Left out, because their features are off: ${[...left].join(', ')}.`);
  return shown.join('\n\n');
}

/** The changelog that comes with the `@buffcore/cli` package folder `cli` (`bundledPath`). */
export function changelogOf(cli: string): string | null {
  const file = bundledPath(cli, 'CHANGELOG.md');
  return file ? readFileSync(file, 'utf8') : null;
}

/**
 * The `@buffcore/cli` the product has installed now, which is the new release's: the package, or
 * the checkout's `packages/cli` when the product is linked to one. Null when none is installed.
 */
export function installedCli(root: string): string | null {
  const cli = join(root, 'node_modules', '@buffcore', 'cli');
  return existsSync(cli) ? realpathSync(cli) : null;
}

/** The changelog of the `@buffcore/cli` the product has installed now. */
export function installedChangelog(root: string): string | null {
  const cli = installedCli(root);
  return cli ? changelogOf(cli) : null;
}

/** Examine the app's Babel config as text, without loading its plugins or running the file. */
export function missingUnistylesPaths(root: string): boolean {
  for (const name of [
    'babel.config.cjs',
    'babel.config.js',
    'babel.config.mjs',
    'babel.config.json',
  ]) {
    try {
      return missingPaths(readFileSync(join(root, 'apps', 'app', name), 'utf8'));
    } catch {
      // This advisory cannot hold up an upgrade if a config is missing or unreadable.
    }
  }
  return false;
}

function missingPaths(config: string): boolean {
  const parsed = tokenize(config, false);
  if (!parsed) return false;
  const offset = unistylesOption(parsed);
  if (offset === undefined) return false;
  if (offset === null) return true;
  const paths = literalPaths(parsed, offset);
  return !!paths && !['packages/ui/', 'packages/app-shell/'].every((path) => paths.includes(path));
}

/** The option's value in a literal Unistyles plugin tuple. Null means the option is absent. */
function unistylesOption({ code, prose }: Tokenized): number | null | undefined {
  const plugin = [...code.matchAll(/\[\s*(['"])react-native-unistyles\/plugin\1\s*,\s*\{/g)].find(
    (match) => !inProse(prose, match.index),
  );
  if (!plugin) return;
  const start = plugin.index + plugin[0].length;
  let depth = 0;
  for (const match of code
    .slice(start)
    .matchAll(/[()[\]{}]|(?:['"]autoProcessPaths['"]|\bautoProcessPaths\b)\s*:\s*/g)) {
    const at = start + match.index;
    if (inProse(prose, at)) continue;
    const [token] = match;
    if (depth === 0 && token === '}') return null;
    if (depth === 0 && token.length > 1) return at + token.length;
    if ('([{'.includes(token)) depth++;
    else if (')]}'.includes(token)) depth--;
  }
}

const STRING = String.raw`(?:"[^"\\\r\n]*"|'[^'\\\r\n]*')`;
const ARRAY = new RegExp(String.raw`^\[\s*((?:${STRING}\s*(?:,\s*|(?=\])))*)\]`);

/** A literal list, inline or bound once by name. Leave computed paths to the product. */
function literalPaths({ code, prose }: Tokenized, offset: number): string[] | undefined {
  let expression = code.slice(offset);
  const name = /^([A-Za-z_$][\w$]*)\s*(?=[,}])/.exec(expression)?.[1];
  if (name) {
    const [binding, duplicate] = [...code.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*/g)].filter(
      (match) => match[1] === name && !inProse(prose, match.index),
    );
    if (!binding || duplicate) return;
    expression = code.slice(binding.index + binding[0].length);
  }
  const list = ARRAY.exec(expression);
  if (!list) return;
  const rest = expression.slice(list[0].length);
  // A property ends at its object separator. A const initializer can also end at a line break.
  if (name) {
    if (!/^(?:[^\S\r\n]*[;\r\n]|\s*$)/.test(rest) || /^\s*[.([?]/.test(rest)) return;
  } else if (!/^\s*[,}]/.test(rest)) return;
  return [...(list[1] ?? '').matchAll(new RegExp(STRING, 'g'))].map(([value]) =>
    value.slice(1, -1),
  );
}
