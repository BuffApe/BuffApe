// `ape agents …`: the limits for coding agents, from one list in buffcore.config.ts.
// `write` turns it into the agent's container, each agent's settings and the code owners; `check`
// fails when they drift (`pnpm lint`); `run` starts the container; `held` holds a merge that
// touches a protected path, or lowers a coverage floor, for a person (the pre-merge-commit hook).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import type { AgentLimits } from '@buffcore/config';
import type { Command } from 'commander';
import { findRoot, loadProduct } from '../../project.ts';
import { MAIN_REF } from '../main-ref.ts';
import { workspaceOf } from '../server/deploy.ts';
import { agentFiles, protectedPaths, WRITTEN } from './files.ts';
import { loweredFloors } from './floors.ts';
import { changedPaths, heldPaths, heldReport, mergeComparison, protectedMain } from './held.ts';
import { runContainer, uncommitted, writeMasks } from './run.ts';

const NO_LIST =
  "buffcore.config.ts has no agents list: add one (a new product's shows how), then run pnpm ape agents write.";

/** The product's list, the repository it limits, and the files ape writes from it. */
export async function agentsContext(root = findRoot()) {
  const product = await loadProduct(root);
  const repo = workspaceOf(root);
  const config = relative(repo, join(root, 'buffcore.config.ts')).replaceAll('\\', '/');
  const read = (path: string) =>
    existsSync(join(repo, path)) ? readFileSync(join(repo, path), 'utf8') : undefined;
  const pnpm = /^pnpm@(\d+\.\d+\.\d+)/.exec(
    JSON.parse(read('package.json') ?? '{}').packageManager ?? '',
  )?.[1];
  if (!pnpm) throw new Error(`${repo}/package.json must name pnpm in packageManager.`);
  const list = product.agents as AgentLimits | undefined;
  const files = list ? agentFiles(list, { config, pnpm, read }) : {};
  const drift = Object.keys(files).filter((path) => read(path) !== files[path]);
  return { product, list, repo, config, files, drift };
}

export async function agentsWrite(root?: string): Promise<void> {
  const { list, repo, files, drift } = await agentsContext(root);
  if (!list) throw new Error(NO_LIST);
  for (const path of drift) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), files[path] as string);
  }
  console.log(
    drift.length ? `Wrote ${drift.join(', ')}.` : 'Every file already says what the list says.',
  );
}

export async function agentsCheck(root?: string): Promise<void> {
  const { list, drift } = await agentsContext(root);
  if (!list) throw new Error(NO_LIST);
  if (drift.length)
    throw new Error(
      `These differ from buffcore.config.ts's agents list: ${drift.join(', ')}. Run pnpm ape agents write, then commit them.`,
    );
  console.log('The agents files say what the list says.');
}

export async function agentsRun(command: string[], root?: string): Promise<void> {
  const { product, list, repo, config, drift } = await agentsContext(root);
  if (!list) throw new Error(NO_LIST);
  if (drift.length)
    throw new Error(`${drift.join(', ')} differ from the list: run pnpm ape agents write first.`);
  const changed = uncommitted(repo, [config, ...WRITTEN]);
  if (changed.length)
    throw new Error(
      `${changed.join(', ')} changed since the last commit: a person approves a change to the limits before an agent runs under them. Commit it, or undo it.`,
    );
  const cover = writeMasks(repo, list.hidden);
  console.log(
    `Hidden from the agent: ${cover.files.length} files and ${cover.folders.length} folders.`,
  );
  process.exitCode = runContainer(repo, `${product.name}-agent`, command);
}

/**
 * How many heads the merge brings in: Git's hook environment, else the repository's MERGE_HEAD
 * (read as a file: a worktree's `.git` names its own folder). Unreadable counts as many.
 */
function incomingCount(repo: string): number {
  const env = Object.keys(process.env).filter((name) => /^GITHEAD_[0-9a-f]{40,64}$/.test(name));
  if (env.length) return env.length;
  try {
    const dot = join(repo, '.git');
    const named =
      existsSync(dot) && statSync(dot).isFile()
        ? /^gitdir:\s*(.+)$/m.exec(readFileSync(dot, 'utf8'))
        : null;
    const dir = named ? resolve(repo, (named[1] as string).trim()) : dot;
    return readFileSync(join(dir, 'MERGE_HEAD'), 'utf8').trim().split(/\s+/).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export async function agentsHeld(base?: string, root?: string): Promise<void> {
  const { list, repo, config } = await agentsContext(root);
  if (!list) return console.log('buffcore.config.ts has no agents list: no path is protected.');
  if (base === 'main' || base === MAIN_REF) base = protectedMain(repo);
  const merge = base ? undefined : mergeComparison(repo);
  const changed = changedPaths(repo, merge ? ['--cached', merge.compareTo] : [`${base}...HEAD`]);
  const catchUp = merge !== undefined && merge.head !== merge.compareTo;
  // A catch-up (main into the change's branch, two parents) holds a protected path only when the
  // result matches neither parent: a path equal to main's version or the branch's own drops out.
  // The branch's own protected edits are judged at the change's merge into main.
  const fromBranch =
    merge && catchUp && incomingCount(repo) === 1
      ? new Set(changedPaths(repo, ['--cached', merge.head]))
      : undefined;
  const judged = fromBranch ? changed.filter((path) => fromBranch.has(path)) : changed;
  const held = heldPaths(protectedPaths(list, config), judged);
  // Coverage floors still compare with the receiving branch, including when catching up to main.
  const configs =
    merge && catchUp
      ? changedPaths(repo, ['--cached', merge.head], [':(glob)**/vitest.config.*ts'])
      : changed;
  const lowered = loweredFloors(repo, configs, base);
  console.log(heldReport(held, lowered));
  if (held.length || lowered.length) process.exitCode = 1;
}

export function addAgentsCommand(program: Command): void {
  const agents = program
    .command('agents')
    .description(
      "Limits for coding agents, from buffcore.config.ts's agents list: their container, settings and code owners",
    );
  agents
    .command('write')
    .description(
      "Write the agent's container, each agent's settings and the code owners from the list",
    )
    .action(() => agentsWrite());
  agents
    .command('check')
    .description('Fail when those files differ from the list (part of pnpm lint)')
    .action(() => agentsCheck());
  agents
    .command('run [command...]')
    .description(
      "Start the agent's container with a command (a shell when none): the repository with its secrets hidden, the network limited",
    )
    .action((command: string[]) => agentsRun(command));
  agents
    .command('held [base]')
    .description(
      "Name the protected paths and coverage floors a person must approve in the staged merge, or in the branch's changes since it left base",
    )
    .action((base?: string) => agentsHeld(base));
}
