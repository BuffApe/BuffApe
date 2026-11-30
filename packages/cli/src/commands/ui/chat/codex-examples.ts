import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob, posix } from 'node:path';
import { CODEX_EXAMPLE_RULES, CODEX_SETTINGS } from '../../agents/files.ts';
import { codexGlob, isHidden, keeps } from '../../agents/patterns.ts';
import { mainCommitSync } from '../../main-ref.ts';
import { portablePaths } from '../../prototype/record-look-paths.ts';
import { hostGitBytes, hostGitSync, localGitEnv } from '../../safe-git.ts';
import { repositoryRoot } from './codex-settings.ts';

export const CODEX_EXAMPLES_ENV = 'APE_CODEX_EXAMPLES';
const CODEX_EXAMPLES_ROOT_ENV = 'APE_CODEX_EXAMPLES_ROOT';

/** Copy paths are relative to the turn's checkout, including nested workspaces. */
export function codexExampleEnv(folder: string, examples?: string): NodeJS.ProcessEnv {
  return examples ? { [CODEX_EXAMPLES_ENV]: examples, [CODEX_EXAMPLES_ROOT_ENV]: folder } : {};
}
// Older generated profiles still allow originals. Windows read ACLs cover every stream.
export const windowsExampleDenials =
  process.platform === 'win32'
    ? ['":workspace_roots"={"**/.env.*"="deny","**/*.example"="deny"}']
    : [];

const exact = '!.env.example';
const wildcard = '!*.example';
const sampleRule = (rule: string) => rule === exact || rule === wildcard;
const gitOptions = { timeout: 4_000, env: localGitEnv };

function approvedRules(settings: string): string[] {
  const line = settings.split('\n').find((line) => line.startsWith(CODEX_EXAMPLE_RULES));
  const rules: unknown = line ? JSON.parse(line.slice(CODEX_EXAMPLE_RULES.length)) : [];
  return Array.isArray(rules) && rules.every((rule) => typeof rule === 'string') ? rules : [];
}

function approvedFiles(entries: string[], rules: string[]) {
  const keepsExample = (name: string) =>
    rules.includes(wildcard) ? name.endsWith('.example') : name === '.env.example';
  const withExceptions = rules.filter((rule) => !keeps(rule) || sampleRule(rule));
  // Match the file and its ancestors, including dot folders that Node's glob skips under **.
  const dotEntries = (path: string) => path.replace(/(^|\/)\./g, '$1~');
  const denials = rules.flatMap((rule) => {
    const glob = rule === '.env.*' ? null : codexGlob(rule);
    return glob === null ? [] : [dotEntries(glob)];
  });
  return entries.flatMap((entry) => {
    const match = /^100(?:644|755) blob ([a-f0-9]{40,64})\t([\s\S]+)$/.exec(entry);
    if (!match?.[1] || !match[2]) return [];
    const path = match[2];
    const normalized = path.toLowerCase();
    if (!keepsExample(posix.basename(normalized))) return [];
    const ancestors = normalized.split('/').slice(0, -1);
    if (ancestors.some((name) => name === '.env' || name.startsWith('.env.') || keepsExample(name)))
      return [];
    if (isHidden(withExceptions, normalized)) return [];
    const parts = dotEntries(normalized).split('/');
    if (
      parts.some((_, index) =>
        denials.some((glob) => matchesGlob(parts.slice(0, index + 1).join('/'), glob)),
      )
    )
      return [];
    return [{ oid: match[1], path }];
  });
}

/** Only regular blobs declared by main's committed policy reach the fresh directory. */
export function copyCodexExamples(product: string) {
  const root = repositoryRoot(product);
  const git = (args: string[]) => hostGitSync(root, args, gitOptions);
  // Ask for the exact branch and use its object ID throughout, even if main moves.
  const commit = mainCommitSync(git);
  // Use ls-tree to distinguish a missing settings file from a failed read.
  if (!git(['ls-tree', commit, '--', CODEX_SETTINGS])) return;
  const rules = approvedRules(git(['cat-file', 'blob', `${commit}:${CODEX_SETTINGS}`])).map(
    (rule) => rule.toLowerCase(),
  );
  if (!rules.some(sampleRule)) return;
  const files = approvedFiles(git(['ls-tree', '-r', '-z', commit]).split('\0'), rules);
  const device = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
  if (
    !portablePaths(files.map(({ path }) => path)) ||
    files.some(({ path }) => path.split('/').some((part) => device.test(part)))
  )
    throw new Error('Unsafe example path in Git');

  const folder = mkdtempSync(join(realpathSync.native(tmpdir()), 'ape-codex-examples-'));
  const close = () => {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // An open Windows handle can keep an approved fixture around after the turn.
    }
  };
  try {
    for (const { oid, path } of files) {
      const target = join(folder, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, hostGitBytes(root, ['cat-file', 'blob', oid], gitOptions), {
        flag: 'wx',
      });
    }
    return { folder, close };
  } catch (error) {
    close();
    throw error;
  }
}
