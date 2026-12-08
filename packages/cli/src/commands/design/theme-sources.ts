import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export interface ThemeSources {
  files: Record<string, string>;
  hash: string;
}

/** Literal import/export-from specifiers only; comments and quoted prose aren't imports. */
function relativeImports(text: string): string[] {
  const tokens = (
    text.match(
      /\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[A-Za-z_$][\w$]*|[^\s]/g,
    ) ?? []
  ).filter((token) => !token.startsWith('//') && !token.startsWith('/*'));
  const imports: string[] = [];
  const quoted = (token?: string) => !!token && /^['"]/.test(token);
  for (let i = 0; i < tokens.length; i++) {
    if (!['import', 'export'].includes(tokens[i] ?? '')) continue;
    let literal = tokens[i] === 'import' && quoted(tokens[i + 1]) ? tokens[i + 1] : undefined;
    if (tokens[i + 1] === '.') continue;
    if (tokens[i + 1] === '(') {
      if (!quoted(tokens[i + 2]) || ![')', ','].includes(tokens[i + 3] ?? '')) continue;
      literal = tokens[i + 2];
    }
    for (let j = i + 1; !literal && j < tokens.length; j++) {
      if ([';', 'import', 'export'].includes(tokens[j] ?? '')) break;
      if (tokens[j] === 'from' && quoted(tokens[j + 1])) literal = tokens[j + 1];
    }
    const specifier = literal?.slice(1, -1);
    if (specifier && /^\.{1,2}[\\/]/.test(specifier)) imports.push(specifier);
  }
  return imports;
}

const inside = (directory: string, file: string) => {
  const path = relative(directory, file);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
};

function sourcePaths(file: string): string[] {
  const extensions = ['.ts', '.tsx', '.js', '.mjs', '.mts', '.cjs', '.cts', '.json'];
  const candidates = extname(file)
    ? [file]
    : [
        file,
        ...extensions.flatMap((extension) => [file + extension, join(file, `index${extension}`)]),
      ];
  const found = candidates.filter(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  );
  return found.length ? found : [file];
}

/**
 * Fresh source text of relative import/export-from edges physically inside design/, without
 * evaluating it, from design/theme.ts or another file there (design/looks.ts).
 */
export function themeSources(root: string, entry = 'theme.ts'): ThemeSources {
  const directory = realpathSync(join(root, 'design'));
  const pending = [join(directory, entry)];
  const sources = new Map<string, string>();
  while (pending.length) {
    const file = realpathSync(pending.pop() as string);
    const name = relative(directory, file).split(sep).join('/');
    if (!inside(directory, file) || sources.has(name)) continue;
    const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    sources.set(name, text);
    for (const specifier of relativeImports(text)) {
      const target = fileURLToPath(new URL(specifier, pathToFileURL(file)));
      if (inside(directory, target)) pending.push(...sourcePaths(target));
    }
  }
  const files = Object.fromEntries([...sources].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return { files, hash: createHash('sha256').update(JSON.stringify(files)).digest('hex') };
}
