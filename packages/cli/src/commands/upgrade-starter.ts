// The starter's own files that `ape upgrade` may bring up to date: the root package.json's check
// scripts and turbo.json, each only while it is still exactly what an earlier starter wrote. A
// file the product changed stays as it is; the upgrade notes say what to change by hand.

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readChanges } from './change-file.ts';
import { type Edit, writeEdits } from './upgrade-files.ts';

const starter = fileURLToPath(new URL('../../templates/product/', import.meta.url));

/** The scripts the starter wrote before `pnpm check` came. */
export const OLD_SCRIPTS = {
  lint: 'biome check . && ape size && ape design check && ape check boundaries && ape check secrets && ape check skills && ape agents check',
  verify: 'turbo run typecheck --continue && pnpm lint && pnpm run test --continue',
};

const ROOT_INPUTS = ['$TURBO_ROOT$/design/**', '$TURBO_ROOT$/prototype/**'];

/** The turbo.json the starter wrote before `pnpm check` came, as parsed. */
export const OLD_TURBO = {
  $schema: 'https://turborepo.com/schema.json',
  agentGuidance: false,
  globalEnv: ['LC_ALL', 'LANG'],
  tasks: {
    typecheck: {
      dependsOn: ['^typecheck'],
      inputs: [
        '$TURBO_DEFAULT$',
        ...ROOT_INPUTS,
        '$TURBO_ROOT$/buffcore.config.ts',
        '$TURBO_ROOT$/tsconfig.base.json',
      ],
      outputs: [],
      outputLogs: 'errors-only',
    },
    test: {
      inputs: [
        '$TURBO_DEFAULT$',
        '$TURBO_ROOT$/vitest.shared.ts',
        ...ROOT_INPUTS,
        '$TURBO_ROOT$/buffcore.config.ts',
      ],
      outputs: ['coverage/coverage-summary.json'],
      env: ['APE_*', 'DATABASE_URL', 'REDIS_URL'],
      outputLogs: 'errors-only',
    },
    build: {
      dependsOn: ['^build'],
      inputs: [
        '$TURBO_DEFAULT$',
        ...ROOT_INPUTS,
        '$TURBO_ROOT$/buffcore.config.ts',
        '$TURBO_ROOT$/tsconfig.base.json',
      ],
      outputs: ['dist/**'],
    },
    dev: { cache: false, persistent: true },
  },
};

/** The current starter's `check`, `verify` and `lint`, as this release's template holds them. */
export async function newScripts(): Promise<{ check: string; verify: string; lint: string }> {
  const { scripts } = JSON.parse(await readFile(join(starter, 'package.json'), 'utf8'));
  return { check: scripts.check, verify: scripts.verify, lint: scripts.lint };
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const quoted = (value: string) => JSON.stringify(value).replace(/\$/g, '$$$$');
const exact = (value: string) => JSON.stringify(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `text` with the old `lint` and `verify` replaced and `check` added before `verify`; null when unsure. */
function replaceScripts(
  text: string,
  next: { check: string; verify: string; lint: string },
): string | null {
  const lint = new RegExp(`("lint"\\s*:\\s*)${exact(OLD_SCRIPTS.lint)}`);
  const verify = new RegExp(`([ \\t]*)("verify"\\s*:\\s*)${exact(OLD_SCRIPTS.verify)}`);
  if (!lint.test(text) || !verify.test(text)) return null;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return text
    .replace(lint, `$1${quoted(next.lint)}`)
    .replace(verify, `$1"check": ${quoted(next.check)},${eol}$1$2${quoted(next.verify)}`);
}

/**
 * Adds to `edits` the starter files to bring up to date (the root package.json's scripts, turbo.json),
 * each only when it is still the earlier starter's. Returns one line for each file changed or kept.
 */
export async function starterEdits(root: string, edits: Edit[]): Promise<string[]> {
  const lines: string[] = [];
  const packageFile = join(root, 'package.json');
  if (existsSync(packageFile)) {
    const planned = edits.find((edit) => edit.file === packageFile);
    const text = planned?.after ?? (await readFile(packageFile, 'utf8'));
    const scripts = (parse(text) as { scripts?: Record<string, unknown> } | undefined)?.scripts;
    const old =
      scripts?.lint === OLD_SCRIPTS.lint &&
      scripts?.verify === OLD_SCRIPTS.verify &&
      scripts?.check === undefined;
    const after = old ? replaceScripts(text, await newScripts()) : null;
    if (after !== null) {
      if (planned) planned.after = after;
      else edits.push({ file: packageFile, before: text, after });
      lines.push(
        'Set the new check, verify and lint scripts in package.json (pnpm check is the quick check).',
      );
    } else if (scripts?.check === undefined)
      lines.push(
        'Kept your own lint and verify scripts in package.json: the upgrade notes say what to change.',
      );
  }
  const turboFile = join(root, 'turbo.json');
  if (existsSync(turboFile)) {
    const text = await readFile(turboFile, 'utf8');
    const next = await readFile(join(starter, 'turbo.json'), 'utf8');
    if (isDeepStrictEqual(parse(text), OLD_TURBO)) {
      edits.push({ file: turboFile, before: text, after: next });
      lines.push("Replaced turbo.json with the new starter's.");
    } else if (!isDeepStrictEqual(parse(text), parse(next)))
      lines.push('Kept your own turbo.json: the upgrade notes say what to change.');
  }
  return lines;
}

/** The open change files (no `doneIn`) whose `doneWhen` runs `pnpm verify`, listed and never edited. */
export async function openVerifyChanges(root: string): Promise<string | null> {
  const { changes } = await readChanges(root);
  const files = changes
    .filter((change) => !change.doneIn && change.doneWhen.some((c) => /\bpnpm verify\b/.test(c)))
    .map((change) => change.file);
  if (files.length === 0) return null;
  return [
    'Open changes whose doneWhen says pnpm verify (left as they are: it is the full check, and it still works):',
    ...files.map((file) => `  ${file}`),
    "pnpm check is the quick check now: it checks only what changed. Until a change's doneWhen says it, that change's agent runs the full check; write it where it fits.",
  ].join('\n');
}

/**
 * What `ape upgrade --notes-from` prints around the notes when an earlier release's `ape upgrade`
 * asks for them: that CLI knows nothing of these starter files, so this release writes them here,
 * after the install. Returns the starter's lines and the open change files' list.
 */
export async function starterAfterInstall(
  root: string,
): Promise<{ lines: string[]; open: string | null }> {
  const edits: Edit[] = [];
  const lines = await starterEdits(root, edits);
  await writeEdits(edits);
  return { lines, open: await openVerifyChanges(root) };
}

/**
 * Set when this release's `ape upgrade` asks the installed CLI for the notes, as it did the starter
 * files and the open list itself; an earlier release's never sets it, so then `--notes-from` does them.
 */
export const NOTES_ONLY = 'APE_UPGRADE_NOTES_ONLY';
