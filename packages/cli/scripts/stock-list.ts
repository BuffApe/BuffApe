import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  isMetro,
  SINGLETONS,
  type StockEntry,
  stockEntry,
  stockPath,
} from '../src/commands/prototype/milestone-stock.ts';

/**
 * The stock list's sources: the product template's toolchain files and scripts today, and every
 * version a release tag shipped. `stock-toolchain.mjs` writes milestone-stock.json from them. It
 * reads BuffCore's own tags, so it lives beside the generator, outside the CLI's source: a product
 * only reads the committed list.
 */
const TEMPLATE = ['packages/cli/templates/product/', 'templates/product/'];

/** What the stock model relies on in each Metro config; a version without it is refused. */
const RESOLVER = `const SINGLETONS = [\n${SINGLETONS.map((name) => `  '${name}',\n`).join('')}];
const fromApp = path.join(__dirname, 'package.json');

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const single = SINGLETONS.some(
    (name) => moduleName === name || moduleName.startsWith(\`\${name}/\`),
  );
  return context.resolveRequest(
    single ? { ...context, originModulePath: fromApp } : context,
    moduleName,
    platform,
  );
};`;

/** The Metro config settings the stock model knows; any other `config.…` a version sets is not. */
const METRO_KEYS = new Set([
  'config.resolver.resolveRequest',
  'config.server',
  'config.server?.enhanceMiddleware',
  'config.watchFolders',
]);
// The shipped exclusions cover generated output directories. Other block lists can hide sources.
const LEGACY_OUTPUT_EXCLUSIONS = String.raw`const blocked = [].concat(config.resolver.blockList ?? []);
config.resolver.blockList = [
  ...blocked,
  new RegExp(/(?:^|[\\/])(?:coverage|\.ape)(?:[\\/]|$)/.source, blocked[0]?.flags),
];`;
const OUTPUT_EXCLUSIONS = String.raw`const blocked = [].concat(config.resolver.blockList ?? []);
const roots = [repoRoot, __dirname, ...config.watchFolders].flatMap((folder) => {
  const root = path.resolve(folder);
  return [root, path.toNamespacedPath(root)];
});
const rootPatterns = [...new Set(roots)].map((root) =>
  root
    .replace(/[\\/]$/, '')
    .split(path.sep)
    .map((part) => part.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'))
    .join(/[\\/]/.source),
);
const generated = /[\\/](?:[^\\/]+[\\/])*(?:coverage|\.ape)(?:[\\/]|$)/;
config.resolver.blockList = [
  ...blocked,
  new RegExp(${`\`^(?:\${rootPatterns.join('|')})\${generated.source}\``}, blocked[0]?.flags),
];`;
/** Resolution and transform settings the model does not cover, however a version spells them. */
const UNMODELLED =
  /\b(?:nodeModulesPaths|disableHierarchicalLookup|sourceExts|assetExts|babelTransformerPath|resolverMainFields|unstable_\w+|blockList|platforms)\b|\b(?:resolver|transformer|serializer)\s*:/;

/** A version the model does not cover (a remap, another resolver or setting) needs the model first. */
export function modelled(path: string, text: string): StockEntry {
  const resolvers = text.match(/resolveRequest\s*=|\balias\b|resolveId|extraNodeModules/g) ?? [];
  const config = text.replace(LEGACY_OUTPUT_EXCLUSIONS, '').replace(OUTPUT_EXCLUSIONS, '');
  const keys = [...config.matchAll(/\bconfig(?:\??\.[A-Za-z_$][\w$]*)+/g)].map(([key]) => key);
  // The config itself is exported as it is: no spread of it into another object, no other export.
  const exports = text.match(/\bmodule\.exports\b[^\n]*/g) ?? [];
  const metro =
    text.includes(RESOLVER) &&
    resolvers.length === 1 &&
    !UNMODELLED.test(config) &&
    keys.every((key) => METRO_KEYS.has(key)) &&
    !/\.\.\.\s*config(?![\w$.?])/.test(text) &&
    exports.length === 1 &&
    exports[0] === 'module.exports = config;';
  const ok = isMetro(path) ? metro : !resolvers.length;
  if (!ok || /\{\{/.test(path)) throw new Error(`The stock model does not cover ${path}`);
  return stockEntry(path, text);
}

/** The template's toolchain files on disk, by path relative to the product root. */
export function templateEntries(repo: string): StockEntry[] {
  const base = join(repo, TEMPLATE[0] as string);
  return (readdirSync(base, { recursive: true }) as string[])
    .map((file) => relative(base, join(base, file)).split(sep).join('/'))
    .filter(stockPath)
    .sort()
    .map((path) => modelled(path, readFileSync(join(base, path), 'utf8')));
}

const git = (repo: string, args: string[]) =>
  execFileSync('git', args, { cwd: repo, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');

/** The release tags this clone holds, sorted. */
export const releaseTags = (repo: string): string[] =>
  git(repo, ['tag', '--list', 'v*']).split('\n').filter(Boolean).sort();

/** Every distinct toolchain file a release tag's template held. */
export function historyEntries(repo: string): StockEntry[] {
  const entries: StockEntry[] = [];
  for (const tag of releaseTags(repo)) {
    for (const line of git(repo, ['ls-tree', '-r', '-z', tag, '--', ...TEMPLATE]).split('\0')) {
      const match = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(line);
      const root = TEMPLATE.find((folder) => match?.[2]?.startsWith(folder));
      if (!match || !root) continue;
      const path = (match[2] as string).slice(root.length);
      if (stockPath(path))
        entries.push(modelled(path, git(repo, ['cat-file', 'blob', match[1] as string])));
    }
  }
  return entries;
}

/** The list: one entry per path and bytes, sorted. */
export function stockList(repo: string): StockEntry[] {
  const unique = new Map<string, StockEntry>();
  for (const entry of [...templateEntries(repo), ...historyEntries(repo)])
    unique.set(`${entry.path}\0${entry.sha256}`, entry);
  return [...unique.values()].sort(
    (a, b) => a.path.localeCompare(b.path) || a.sha256.localeCompare(b.sha256),
  );
}
