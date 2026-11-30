import { type Rule, repositoryFiles, SECRET_FILE, SECRET_RULES } from './check-secrets.ts';

/**
 * `ape check public`: what must not be in a public tree (BC-D21). One rule is a name and a
 * pattern; each line of each text file is tried against all of them: these, and the secret rules
 * `ape check secrets` runs (its allowlist is a product's: BuffCore keeps none).
 * (Where a pattern is written, it is also spelled so that its own source does not match it.)
 */
const RULES: readonly Rule[] = [
  {
    name: 'private IPv4 address (use 192.0.2.x, 198.51.100.x or 203.0.113.x in examples)',
    pattern:
      /(?<![\d.])(10\.\d{1,3}|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}(?!\d|\.\d)/,
  },
  {
    name: 'link into a sibling repository (say it in words)',
    pattern: /\.\.[\\/]BuffApe\b/,
  },
  { name: 'link to a private claude.ai artifact', pattern: /claude\.ai\/artifact\// },
  { name: 'path into a .ssh folder', pattern: /\.ssh[\\/]/ },
  ...SECRET_RULES,
];

/** The `file:line: rule` of every hit in one file's text. */
export function scan(path: string, text: string): string[] {
  const hits: string[] = [];
  for (const [index, line] of text.split('\n').entries()) {
    for (const { name, pattern } of RULES) {
      if (pattern.test(line)) hits.push(`${path}:${index + 1}: ${name}`);
    }
  }
  return hits;
}

/** Hits across the repository's files: tracked, plus new ones not ignored (what the next commit adds). */
export function findPublicLeaks(dir: string): string[] {
  const hits: string[] = [];
  for (const { path, text } of repositoryFiles(dir)) {
    if (SECRET_FILE.test(path)) hits.push(`${path}: a secret or data file, by its name`);
    if (text !== undefined) hits.push(...scan(path, text));
  }
  return hits;
}

export function checkPublic(dir = process.cwd()): void {
  const hits = findPublicLeaks(dir);
  if (hits.length === 0) return;
  console.error(`Not for a public tree (BC-D21):\n  ${hits.join('\n  ')}`);
  process.exitCode = 1;
}
