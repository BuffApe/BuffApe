import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * `ape check secrets`: no secret in the repository's files (BR10). One rule list, the secret
 * rules: this check runs them, `ape check public` runs them with its own, and `ape build` reads
 * its bundles with them. A hit names the file, the line and the rule, never the value.
 * (Where a pattern is written, it is also spelled so that its own source does not match it.)
 */
export interface Rule {
  name: string;
  pattern: RegExp;
}

/** A literal password in a URL: not a placeholder ($VAR, ${…}, %s, <…>, {{…}}, […], ***). */
const URL_PASSWORD = /\b[a-z][\w+.-]{0,20}:\/\/[^\s/:@'"`]*:(?![$%<{[*])[^\s/@'"`]+@/;
/**
 * Hosts the internet can't reach by that name: this computer, one word (a container's name),
 * the names and addresses kept for examples and private networks (RFC 2606, 6761, 5737; .internal).
 */
const LOCAL_HOST =
  /(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\]|[\w-]+|(?:[\w-]+\.)*(?:[\w-]+\.(?:test|example|invalid|localhost|local|internal)|example\.(?:com|net|org)|home\.arpa)|192\.0\.2\.\d+|198\.51\.100\.\d+|203\.0\.113\.\d+)(?![\w.-])/;

export const SECRET_RULES: readonly Rule[] = [
  { name: 'private key block', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  // Long enough to be a real key; the short fakes in tests ("sk-ant-test-…") pass.
  { name: 'Anthropic API key', pattern: /sk-ant-[\w-]{32,}/ },
  { name: 'GitHub token', pattern: /ghp_[A-Za-z0-9]{20,}/ },
  { name: 'AWS access key', pattern: /AKIA[0-9A-Z]{16}/ },
  { name: 'Slack token', pattern: /xox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'OpenAI API key', pattern: /sk-(proj|svcacct|admin)-[\w-]{32,}/ },
  { name: 'Google API key', pattern: /AIza[\w-]{35}/ },
  // Live keys only: a test-mode key (sk_test_) reaches no money or real data; pk_ is public.
  { name: 'Stripe live key', pattern: /[rs]k_live_[A-Za-z0-9]{16,}/ },
  // A literal value; a placeholder ($NAME, ${NAME}, a printf %s) is fine.
  { name: 'npm auth token', pattern: /_authToke[n]=(?![$%])[^\s'"]/ },
  {
    name: 'password in a URL',
    pattern: new RegExp(`${URL_PASSWORD.source}(?!${LOCAL_HOST.source})`, 'i'),
  },
];

/** Files that are secrets or data by their name, whatever they hold: `.env` (not its `.example`), keys, dumps. */
export const SECRET_FILE =
  /(^|\/)\.env(\.(?!example$)[^/]*)?$|(^|\/)\.secrets\/|\.(db|sqlite|dump|pem|key|p12|pfx)$|(^|\/)id_(rsa|ed25519)$/;

/** Values known to be public, one a line at the product's root; a line starting with `#` is a note. */
export const ALLOWLIST = 'secrets-allow.txt';

export function allowedValues(root: string): string[] {
  const file = join(root, ALLOWLIST);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

const BINARY =
  /\.(png|jpe?g|gif|webp|avif|ico|icns|pdf|woff2?|ttf|otf|eot|zip|gz|tgz|mp[34]|mov|wav|ogg|webm|wasm)$/i;

/** Binary files (by extension, or a NUL byte) and the lockfile are not read. */
export function isSkipped(path: string, bytes?: Uint8Array): boolean {
  if (BINARY.test(path) || path === 'pnpm-lock.yaml' || path.endsWith('/pnpm-lock.yaml'))
    return true;
  return bytes?.subarray(0, 8000).includes(0) ?? false;
}

const GLOBAL = SECRET_RULES.map(({ name, pattern }) => ({
  name,
  pattern: new RegExp(pattern.source, `${pattern.flags}g`),
}));

/** Each line's broken rules, leaving out a match that is part of an allowed value. */
export function secretHits(text: string, allowed: readonly string[] = []) {
  const hits: { line: number; rule: string }[] = [];
  // Most files hold nothing: one pass over the whole text first (no rule spans a line).
  if (!SECRET_RULES.some(({ pattern }) => pattern.test(text))) return hits;
  for (const [index, line] of text.split('\n').entries())
    for (const { name, pattern } of GLOBAL)
      for (const [match] of line.matchAll(pattern))
        if (!allowed.some((value) => value.includes(match))) {
          hits.push({ line: index + 1, rule: name });
          break;
        }
  return hits;
}

/** The repository's files, tracked plus new ones not ignored (what the next commit adds), with their text when it is read. */
export function* repositoryFiles(dir: string): Generator<{ path: string; text?: string }> {
  const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: dir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  for (const path of new Set(listed.split('\n').filter(Boolean))) {
    if (isSkipped(path)) {
      yield { path };
      continue;
    }
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(dir, path));
    } catch {
      continue; // deleted, still in the index
    }
    yield isSkipped(path, bytes) ? { path } : { path, text: bytes.toString('utf8') };
  }
}

/** `file:line: rule` for each secret in the repository, and `file: …` for each secret file by its name. */
export function findSecrets(dir: string): string[] {
  const allowed = allowedValues(dir);
  const hits: string[] = [];
  for (const { path, text } of repositoryFiles(dir)) {
    if (SECRET_FILE.test(path)) hits.push(`${path}: a secret or data file, by its name`);
    for (const { line, rule } of text ? secretHits(text, allowed) : [])
      hits.push(`${path}:${line}: ${rule}`);
  }
  return hits;
}

export function checkSecrets(dir = process.cwd()): void {
  const hits = findSecrets(dir);
  if (hits.length === 0) return;
  console.error(
    `Secrets in the repository (each named, never its value):\n  ${hits.join('\n  ')}\n` +
      `Move each into the environment (.env, never committed). A value public by design goes in ${ALLOWLIST}, one a line.`,
  );
  process.exitCode = 1;
}
