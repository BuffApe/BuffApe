// What a fresh turn keeps of the person's and the product's Claude settings, though it loads none
// of their files (`--setting-sources=`, so no allow rule can widen what it runs): their deny rules,
// and the person's sign-in setup. Never their allow rules, hooks or MCP servers.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLANNING_SETTINGS } from './permissions.ts';

/** The product's settings files, under its folder. */
const PROJECT_SETTINGS = ['.claude/settings.json', '.claude/settings.local.json'];
/** The person's settings keys that only say how Claude Code signs in or reports. */
const SIGN_IN_KEYS = [
  'env',
  'apiKeyHelper',
  'awsAuthRefresh',
  'awsCredentialExport',
  'otelHeadersHelper',
];

function settingsFile(path: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const denies = (settings: Record<string, unknown>) => {
  const deny = (settings.permissions as { deny?: unknown } | undefined)?.deny;
  return Array.isArray(deny)
    ? deny.filter(
        (rule): rule is string =>
          typeof rule === 'string' && rule.length <= 300 && !/["%!\r\n]/.test(rule),
      )
    : [];
};

/** The deny rules of the product's and the person's settings, as plain values a launch can quote. */
export function settingDenies(folder: string, home = homedir()): string[] {
  return [
    ...PROJECT_SETTINGS.map((file) => join(folder, file)),
    join(home, '.claude', 'settings.json'),
  ]
    .flatMap((file) => denies(settingsFile(file)))
    .slice(0, 200);
}

/** The turn's flag settings: hooks off, and the person's sign-in keys when they have any. */
export function freshSettings(home = homedir()): Record<string, unknown> {
  const user = settingsFile(join(home, '.claude', 'settings.json'));
  const signIn = Object.fromEntries(
    SIGN_IN_KEYS.filter((key) => user[key] !== undefined).map((key) => [key, user[key]]),
  );
  return { ...JSON.parse(PLANNING_SETTINGS), ...signIn };
}

/**
 * The `--settings` value for one launch: the fixed JSON when the person has no sign-in keys, else
 * a file of the launch's own (their values never pass through a command line), removed with it.
 */
export function openFreshSettings(home = homedir()): { value: string; close: () => void } {
  const settings = freshSettings(home);
  if (Object.keys(settings).length === 1) return { value: PLANNING_SETTINGS, close: () => {} };
  const folder = mkdtempSync(join(tmpdir(), 'ape-fresh-'));
  const file = join(folder, 'settings.json');
  if (/["%!\r\n]/.test(file)) {
    rmSync(folder, { recursive: true, force: true });
    return { value: PLANNING_SETTINGS, close: () => {} };
  }
  writeFileSync(file, JSON.stringify(settings), { mode: 0o600 });
  return { value: file, close: () => rmSync(folder, { recursive: true, force: true }) };
}
