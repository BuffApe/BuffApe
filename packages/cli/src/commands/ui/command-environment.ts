import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { hostGit } from '../safe-git.ts';
import { t } from './command-environment.en.ts';
import { publicShellSetting } from './public-shell.ts';
import { redactOutput } from './redacted-stream.ts';
import { linkedWorktree, worktreeEnvironment } from './worktree-environment.ts';

const git = (root: string, args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe', windowsHide: true });

/** The product path in Git's primary checkout or a named branch, with its monorepo offset. */
export function checkoutRoot(root: string, branch?: string): string {
  try {
    return checkoutAt(
      root,
      git(root, ['rev-parse', '--show-toplevel']),
      git(root, ['worktree', 'list', '--porcelain', '-z']),
      branch ? `refs/heads/${branch}` : undefined,
    );
  } catch {
    throw new Error(t('checks.environment.root'));
  }
}

/** The same read without blocking the event loop: the studio's cached facts use it. */
export async function checkoutRootAsync(root: string, branch?: string): Promise<string> {
  try {
    const [top, list] = await Promise.all([
      hostGit(root, ['rev-parse', '--show-toplevel'], { timeout: 10_000 }),
      hostGit(root, ['worktree', 'list', '--porcelain', '-z'], { timeout: 10_000 }),
    ]);
    return checkoutAt(root, top, list, branch ? `refs/heads/${branch}` : undefined);
  } catch {
    throw new Error(t('checks.environment.root'));
  }
}

export function checkoutAt(root: string, top: string, list: string, ref?: string): string {
  const records = list.split('\0\0');
  const checkout = ref
    ? records.find((record) => record.split('\0').includes(`branch ${ref}`))
    : records[0];
  const path = checkout
    ?.split('\0')
    .find((field) => field.startsWith('worktree '))
    ?.slice(9);
  if (!path) throw new Error();
  return realpathSync.native(
    resolve(
      realpathSync.native(path),
      relative(realpathSync.native(top.trim()), realpathSync.native(root)),
    ),
  );
}

// Known public configuration stays readable; private values of six or more characters are hidden.
const PUBLIC = new Set([
  'BASE_URL',
  'APE_ENV',
  'NODE_ENV',
  'APE_API_PORT',
  'APE_API_HOST',
  'APE_API_URL',
  'APE_APP_URL',
  'APE_ADMIN_URL',
  'APE_PUBLIC_URL',
  'APE_PUBLIC_PATH',
  'APE_S3_BUCKET',
  'APE_S3_ENDPOINT',
  'APE_AI_MODE',
  'APE_DEV_SERVICES',
  'APE_REDIS_PREFIX',
  'GOOGLE_VERTEX_PROJECT',
  'GOOGLE_VERTEX_LOCATION',
  'TURNSTILE_SITE_KEY',
]);

const publicValue = (key: string, value: string | undefined) => {
  if (!PUBLIC.has(key.toUpperCase())) return false;
  if (
    key.toUpperCase() === 'BASE_URL' &&
    value?.startsWith('/') &&
    !value.startsWith('//') &&
    !/[?#]/.test(value)
  )
    return true;
  if (!key.toUpperCase().endsWith('_URL') && key.toUpperCase() !== 'APE_S3_ENDPOINT') return true;
  try {
    const url = new URL(value ?? '');
    return (
      ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
};

/** Hide both saved values and overrides in the environment actually passed to a child. */
export function hiddenSettings(values: NodeJS.ProcessEnv, source: NodeJS.ProcessEnv) {
  const inherited = environmentLookup(source);
  return [
    ...new Set(
      Object.keys(values)
        .flatMap((key) => [values[key], inherited(key)].filter((value) => !publicValue(key, value)))
        .concat(
          Object.entries(source)
            .filter(([key, value]) => !publicValue(key, value) && !publicShellSetting(key))
            .map(([, value]) => value),
        )
        .filter((value): value is string => typeof value === 'string')
        .flatMap((value) => [value, value.trim()])
        .filter((value) => value.length >= 6 && value.trim() !== ''),
    ),
  ].sort((a, b) => b.length - a.length);
}

function environmentLookup(source: NodeJS.ProcessEnv) {
  const fold = (key: string) => (process.platform === 'win32' ? key.toUpperCase() : key);
  const values = new Map(Object.entries(source).map(([key, value]) => [fold(key), value]));
  return (key: string) => values.get(fold(key));
}

/** A linked checkout never reads another checkout's secrets, even when the shell holds them. */
export function commandEnvironment(
  root: string,
  source: NodeJS.ProcessEnv = process.env,
  mainSnapshot = false,
) {
  let linked: boolean;
  try {
    linked = linkedWorktree(root);
  } catch {
    throw new Error(t('checks.environment.root'));
  }
  const trusted = mainSnapshot && realpathSync.native(root) === checkoutRoot(root, 'main');
  const file = join(root, '.env');
  const own = linked && !trusted ? worktreeEnvironment(root, source) : undefined;
  const values = own?.values ?? (existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {});
  source = own?.source ?? source;
  const inherited = environmentLookup(source);
  const environment = { ...values, ...source };
  for (const key of Object.keys(values))
    if (inherited(key) !== undefined) environment[key] = inherited(key);
  const hidden = hiddenSettings(values, source);
  const redact = (output: string) => redactOutput(output, hidden).text;
  return { environment, redact, linked, hidden };
}
