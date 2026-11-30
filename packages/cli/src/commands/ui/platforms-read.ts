import { lstatSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { StudioState } from '@buffcore/contracts/workbench';
import { surfaceDir } from '../prototype/export.ts';
import { boundedText } from './bounded-text.ts';

type Platforms = NonNullable<StudioState['platforms']>;

/** One bounded read of a regular file whose folders and name are not links; null when anything is off. */
function readFile(root: string, ...parts: string[]): string | null {
  try {
    let path = root;
    for (const part of parts) {
      path = join(path, part);
      if (lstatSync(path).isSymbolicLink()) return null;
    }
    return boundedText(path, 64 * 1024);
  } catch {
    return null;
  }
}

const TOKEN =
  /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[\w$]+|[^\s]/g;
const KEY = new Set(['platforms', "'platforms'", '"platforms"']);
const NAME = /^(['"])[^\\\r\n]+\1$/;

/** `platforms: ['web', ...]` as a literal; a spread, a variable or anything computed is unknown. */
function listed(source: string): string[] | undefined {
  const tokens = (source.match(TOKEN) ?? []).filter((t) => !/^\/[/*]/.test(t));
  if (tokens.some((t, i) => t === '.' && tokens[i + 1] === '.' && tokens[i + 2] === '.'))
    return undefined;
  const keys = tokens.flatMap((t, i) => (KEY.has(t) ? [i] : []));
  const at = keys[0];
  if (keys.length !== 1 || at === undefined || tokens[at + 1] !== ':' || tokens[at + 2] !== '[')
    return undefined;
  const names: string[] = [];
  let i = at + 3;
  while (tokens[i] !== ']') {
    const name = tokens[i];
    if (name === undefined || !NAME.test(name)) return undefined;
    names.push(name.slice(1, -1));
    i++;
    if (tokens[i] === ',') i++;
    else if (tokens[i] !== ']') return undefined;
  }
  return [',', '}'].includes(tokens[i + 1] ?? '') ? names : undefined;
}

const text = (value: unknown) =>
  typeof value === 'string' && value && value.length <= 200 ? value : undefined;

/** The store IDs in the app's `app.json`; none when the file or a key is missing or invalid. */
function storeIds(root: string): { ios?: string; android?: string } {
  const folder = surfaceDir(root, 'app');
  const raw = folder && readFile(root, ...relative(root, folder).split(sep), 'app.json');
  try {
    const expo = JSON.parse(raw ?? 'null')?.expo;
    return { ios: text(expo?.ios?.bundleIdentifier), android: text(expo?.android?.package) };
  } catch {
    return {};
  }
}

/** Which phone platforms the product lists, with their store IDs; undefined = unknown. */
export function readPlatforms(root: string): Platforms | undefined {
  const config = readFile(root, 'buffcore.config.ts');
  const names = config === null ? undefined : listed(config);
  if (!names) return undefined;
  const ids = storeIds(root);
  const one = (name: 'ios' | 'android') => {
    const id = ids[name];
    return {
      on: names.includes(name),
      ...(id ? { id } : {}),
      ...(id?.startsWith('com.example.') ? { placeholder: true } : {}),
    };
  };
  return { ios: one('ios'), android: one('android') };
}
