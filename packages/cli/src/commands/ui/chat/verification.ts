import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { type Change, readChange } from '../../change-file.ts';
import { installedCli } from '../../upgrade-notes.ts';

type Step = Pick<Chat, 'work' | 'page' | 'change'>;
export const verifiesProduct = ({ work, page }: Partial<Step>) =>
  work === 'design' && (page === 'brand' || page === 'prototype');

/** Verification scripts only; no appended arguments, shell syntax or permission wildcards. */
function exactScript(command: string, names: ReadonlySet<string>): boolean {
  if (command === 'pnpm ape size') return names.has('ape');
  const match = /^pnpm (?:run )?([a-zA-Z0-9:_-]+)$/.exec(command);
  return !!match && match[1] !== 'ape' && names.has(match[1] as string);
}

function scripts(root: string): Map<string, string> {
  try {
    const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    return new Map(
      Object.entries<unknown>(scripts ?? {}).filter(
        (entry): entry is [string, string] =>
          /^(?:ape|(?:test|typecheck|check|verify|lint)(?::[a-zA-Z0-9_-]+)*)$/.test(entry[0]) &&
          typeof entry[1] === 'string' &&
          !!entry[1].trim(),
      ),
    );
  } catch {
    return new Map();
  }
}

/** A plain Turbo task, with an optional concurrency limit, takes `--force` via `pnpm run`. */
const noCache = (command: string | undefined) =>
  /^turbo run [a-zA-Z0-9:_-]+(?: --concurrency=[1-9][0-9]*)?$/.test(command ?? '');

/** Reuse the studio's change header parser; never import executable product configuration. */
function changeCommands(root: string, change?: string): string[] {
  try {
    const directory = join(root, 'plan/changes');
    const changes = readdirSync(directory)
      .filter((file) => file.endsWith('.md') && (!change || file.startsWith(`${change}-`)))
      .map((file) => readChange(file, readFileSync(join(directory, file), 'utf8')))
      .filter((entry): entry is Change => !('field' in entry));
    if (change && changes.length !== 1) return [];
    return changes.flatMap((entry) => entry.doneWhen);
  } catch {
    return [];
  }
}

function declarations(root: string, declared: string[]) {
  const declaredScripts = scripts(root);
  const names = new Set(declaredScripts.keys());
  const cli = installedCli(root);
  if (cli && existsSync(join(cli, 'bin/ape.mjs'))) names.add('ape');
  return {
    commands: [
      ...new Set([
        ...['test', 'typecheck', 'lint']
          .filter((name) => names.has(name))
          .flatMap((name) => [
            `pnpm ${name}`,
            ...(name !== 'lint' && noCache(declaredScripts.get(name))
              ? [`pnpm run ${name} --force`]
              : []),
          ]),
        ...(names.has('ape') ? ['pnpm ape size'] : []),
        ...declared.filter((command) => exactScript(command, names)),
      ]),
    ],
    unavailable: declared.some((command) => !exactScript(command, names)),
  };
}

export function productVerification(root: string, step: Partial<Step>) {
  return verifiesProduct(step)
    ? declarations(root, step.change ? changeCommands(root, step.change) : [])
    : { commands: [], unavailable: false };
}

export function verificationCommands(root: string, step: Partial<Step>): string[] {
  return productVerification(root, step).commands;
}

export const verificationRules = (commands: readonly string[]) =>
  commands.flatMap((command) => [`Bash(${command})`, `PowerShell(${command})`]);

/** Windows quoting validates declared arguments independently of the per-work grant. */
export const verificationShimRules = (root: string) =>
  verificationRules(declarations(root, changeCommands(root)).commands);
