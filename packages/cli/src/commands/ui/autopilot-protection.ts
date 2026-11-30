import { join, relative } from 'node:path';
import { protectedPaths } from '../agents/files.ts';
import { heldPaths } from '../agents/held.ts';
import { defaultMergeTools, type MergeGit } from '../change-merge.ts';
import { mainCommit } from '../main-ref.ts';
import { shownFiles } from '../shown-files.ts';
import { AutoAsk, autoLocale, autoT } from './autopilot-person.ts';

/** The paths the person reads: ten at most, cleaned, as every merge refusal shows them. */
const shown = (files: readonly string[]) =>
  shownFiles(files, autoLocale(), (count) => autoT('auto.more', { count }));

const AGENTS = /^(?:agents|'agents'|"agents")$/;

/**
 * Read only a direct literal/defineProduct policy; unresolved overrides always ask. A plain
 * literal config that names no `agents.protected` returns `absent` (Autopilot passes none).
 */
export function literalProtection(source: string, absent?: string[]): string[] | undefined {
  return literalAgentPaths(source, 'protected', absent);
}

export function literalAgentPaths(
  source: string,
  key: 'protected' | 'hidden',
  absent?: string[],
): string[] | undefined {
  const tokens =
    source
      .match(
        /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[\w$]+|[^\s]/g,
      )
      ?.filter((token) => !token.startsWith('//') && !token.startsWith('/*')) ?? [];
  const starts = tokens.flatMap((token, i) =>
    AGENTS.test(token) && tokens[i + 1] === ':' && tokens[i + 2] === '{' ? [i + 3] : [],
  );
  if (!starts.length) {
    // `agents` appears nowhere and the export has no spread or computed key: it has no list.
    const object = exportObject(tokens);
    return object !== undefined &&
      !tokens.some((token) => AGENTS.test(token)) &&
      !computedParent(tokens, object + 1)
      ? absent
      : undefined;
  }
  if (starts.length !== 1 || computedParent(tokens, (starts[0] as number) - 3)) return undefined;
  let depth = 1;
  let found: string[] | undefined;
  for (let i = starts[0] as number; i < tokens.length && depth; i++) {
    const token = tokens[i];
    if (token === '{') depth++;
    if (token === '}') depth--;
    if (depth !== 1) continue;
    if (computedKey(tokens, i)) return undefined;
    if (token !== key && token !== `'${key}'` && token !== `"${key}"`) continue;
    if (found || tokens[i + 1] !== ':' || tokens[i + 2] !== '[') return undefined;
    const array = literalArray(tokens, i + 3);
    if (!array) return undefined;
    found = array.values;
    i = array.end;
  }
  return depth === 0 ? (found ?? absent) : undefined;
}

/** The `{` of `export default {` or `export default defineProduct({`. */
function exportObject(tokens: string[]): number | undefined {
  const at = tokens.findIndex((token, i) => token === 'export' && tokens[i + 1] === 'default');
  if (at < 0) return undefined;
  if (tokens[at + 2] === '{') return at + 2;
  if (tokens[at + 2] === 'defineProduct' && tokens[at + 3] === '(' && tokens[at + 4] === '{')
    return at + 4;
  return undefined;
}

function computedKey(tokens: string[], i: number): boolean {
  return (
    (tokens[i] === '.' && tokens[i + 1] === '.' && tokens[i + 2] === '.') ||
    (tokens[i] === '[' && ['{', ','].includes(tokens[i - 1] ?? '')) ||
    ['get', 'set'].includes(tokens[i] ?? '')
  );
}

function computedParent(tokens: string[], agents: number): boolean {
  const stack: number[] = [];
  for (let i = 0; i < agents; i++) {
    if (tokens[i] === '{') stack.push(i);
    if (tokens[i] === '}') stack.pop();
  }
  const start = stack.at(-1);
  if (start === undefined) return true;
  const call =
    tokens[start - 1] === '(' &&
    tokens[start - 2] === 'defineProduct' &&
    tokens[start - 3] === 'default' &&
    tokens[start - 4] === 'export';
  if (!call && !(tokens[start - 1] === 'default' && tokens[start - 2] === 'export')) return true;
  if (call && !configImport(tokens)) return true;
  let depth = 0;
  let brackets = 0;
  for (let i = start; i < tokens.length; i++) {
    if (tokens[i] === '{') depth++;
    if (tokens[i] === '}') depth--;
    if (depth === 0) {
      const after = call ? i + 2 : i + 1;
      if (call && tokens[i + 1] !== ')') return true;
      return (
        tokens[after] !== undefined && (tokens[after] !== ';' || tokens[after + 1] !== undefined)
      );
    }
    if (
      depth === 1 &&
      brackets === 0 &&
      (computedKey(tokens, i) ||
        (/^(?:agents|'agents'|"agents")$/.test(tokens[i] ?? '') && i !== agents))
    )
      return true;
    if (depth === 1 && tokens[i] === '[') brackets++;
    if (depth === 1 && tokens[i] === ']') brackets--;
  }
  return true;
}

function configImport(tokens: string[]): boolean {
  return tokens.some((token, i) => {
    if (token !== 'import' || tokens[i + 1] !== '{') return false;
    const end = tokens.indexOf('}', i + 2);
    if (
      end < 0 ||
      tokens[end + 1] !== 'from' ||
      !/^['"]@buffcore\/config['"]$/.test(tokens[end + 2] ?? '')
    )
      return false;
    return tokens
      .slice(i + 2, end)
      .some(
        (name, offset, names) =>
          name === 'defineProduct' && names[offset - 1] !== 'as' && names[offset + 1] !== 'as',
      );
  });
}

function literalArray(
  tokens: string[],
  start: number,
): { values: string[]; end: number } | undefined {
  const values: string[] = [];
  let i = start;
  while (tokens[i] !== ']') {
    const value = tokens[i];
    if (!value || !/^(['"])[^\\\r\n]+\1$/.test(value)) return undefined;
    values.push(value.slice(1, -1));
    i++;
    if (tokens[i] === ',') i++;
    else if (tokens[i] !== ']') return undefined;
  }
  return { values, end: i };
}

export async function autoProtection(
  root: string,
  files: readonly string[],
  git: MergeGit = defaultMergeTools.git,
): Promise<void> {
  const unconditional = files.filter((file) =>
    /(?:^|\/)plan(?:\/(?:agents\.md|places\.json))?$|(?:^|\/)buffcore\.config\.ts$/i.test(file),
  );
  if (unconditional.length)
    throw new AutoAsk(autoT('auto.protected', { files: shown(unconditional) }));
  let patterns: string[];
  try {
    const main = await mainCommit(root, git);
    const source = await git(root, ['show', `${main}:./buffcore.config.ts`]);
    const protectedList = literalProtection(source);
    if (!protectedList) throw new Error();
    const repo = (await git(root, ['rev-parse', '--show-toplevel'])).trim();
    const config = relative(repo, join(root, 'buffcore.config.ts')).replaceAll('\\', '/');
    patterns = protectedPaths({ protected: protectedList, hidden: [], owners: [] }, config);
  } catch {
    throw new AutoAsk(autoT('auto.protection'));
  }
  // The agents' shared path matcher, as `ape agents held` uses it.
  const held = heldPaths(patterns, files);
  if (held.length) throw new AutoAsk(autoT('auto.protected', { files: shown(held) }));
}
