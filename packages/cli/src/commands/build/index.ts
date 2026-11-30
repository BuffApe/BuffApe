// `ape build [web|android|ios] [--json]`: the product built for one platform, from the commit
// checked out, into `dist/build-<commit>/<platform>/`. `--json` prints one result for tools (the
// workbench shows it): exit 0 built, 1 a build failed, 2 couldn't run (AI_NATIVE.md).
import type { Command } from 'commander';
import { findRoot } from '../../project.ts';
import { printJson } from '../json.ts';
import { isLinked, repoRoot } from '../link.ts';
import { buildAndroid } from './android.ts';
import { buildIos } from './ios.ts';
import type { BuildOnAgent } from './mac.ts';
import { platformGate } from './platform-gate.ts';
import { type Runner, shell } from './runner.ts';
import { buildServerAction } from './server.ts';
import { t } from './server-text.ts';
import { fromRoot, PLATFORMS, type Platform, targetOf } from './target.ts';
import { buildWeb } from './web.ts';

export interface BuildOptions {
  json?: boolean;
  /** Server only: the Docker image's os/arch. */
  platform?: string;
  /** iOS only: with Expo's tools on this Mac instead of Expo's build service. */
  local?: boolean;
  /** iOS only: buffape, expo or mac (ios.ts). */
  builder?: string;
  /** iOS with the mac builder: an unsigned build for the simulator. */
  simulator?: boolean;
}

/** What `--json` prints, and the words are made from. */
export interface BuildResult {
  ok: boolean;
  platform: Platform;
  /** The short hash checked out; `null` in a new product with no commit yet (web only). */
  commit: string | null;
  /** Files changed since the commit (a web build includes them, Android leaves them out). */
  changed: boolean;
  /** The commit's folder, from the product's root. */
  folder: string;
  /** What was made: folders and files from the product's root, or the links Expo's service gave. */
  outputs: string[];
  durationMs: number;
  /** Why it failed, in words. */
  error?: string;
}

export interface BuildDeps {
  root?: string;
  run?: Runner;
  platform?: NodeJS.Platform;
  /** The build agent's client, for the mac builder. */
  agent?: BuildOnAgent;
}

/** Build one platform; refuse (throw) when it can't run, answer `ok: false` when a build failed. */
export async function build(
  name: string | undefined,
  options: BuildOptions,
  deps: BuildDeps = {},
): Promise<BuildResult> {
  const started = performance.now();
  const platform = (name ?? 'web') as Platform;
  if (!PLATFORMS.includes(platform)) throw new Error(t('build.unknown', { name }));
  if ((options.local || options.builder || options.simulator) && platform !== 'ios')
    throw new Error('--local, --builder and --simulator are for ape build ios only.');
  if (options.platform) throw new Error(t('build.server.platformOnly'));
  const { root = findRoot(), run = shell } = deps;
  // A native build packs node_modules, where a linked BuffCore is only a link to its source.
  if (platform !== 'web' && (await isLinked(repoRoot(root))))
    throw new Error(
      `The ${platform} build can't run while this product is linked to BuffCore's source (ape link): ` +
        'run ape unlink first, or install BuffCore from a registry. The web build works linked.',
    );
  if (platform !== 'web') await platformGate(root, platform, options);
  const target = targetOf(root, platform);
  const step =
    platform === 'web'
      ? await buildWeb(target, run)
      : platform === 'android'
        ? await buildAndroid(target, run)
        : await buildIos(target, run, options, deps.platform, deps.agent);
  const named = (out: string) => (/^https?:/.test(out) ? out : fromRoot(target, out));
  return {
    ok: !step.error,
    platform,
    commit: target.commit,
    changed: target.changed,
    folder: fromRoot(target, target.folder),
    outputs: step.outputs.map(named),
    durationMs: Math.round(performance.now() - started),
    ...(step.error ? { error: step.error } : {}),
  };
}

/** The result in words, on stdout. */
export function sayResult(result: BuildResult): string {
  const seconds = Math.round(result.durationMs / 1000);
  const of = result.commit ? `commit ${result.commit}` : 'the files here (no commit yet)';
  if (!result.ok) return `\nThe ${result.platform} build of ${of} failed: ${result.error}`;
  const made = result.outputs.length
    ? result.outputs.map((out) => `\n  ${out}`).join('')
    : "\n  (Expo's build service gave its link above)";
  return `\nThe ${result.platform} build of ${of} is made, in ${seconds} s:${made}`;
}

async function action(name: string | undefined, options: BuildOptions): Promise<void> {
  if (name === 'server') return buildServerAction(options);
  if (options.json) return printJson(() => build(name, options));
  try {
    const result = await build(name, options);
    console.log(sayResult(result));
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}

export function addBuildCommand(program: Command): void {
  program
    .command('build')
    .argument('[platform]', t('build.targets'))
    .description(t('build.description'))
    .option('--platform <os/arch>', t('build.server.platform'))
    .option(
      '--builder <builder>',
      'ios only: buffape (the default, or APE_IOS_BUILDER), expo (your Expo login) or mac (your Mac running the build agent)',
    )
    .option('--simulator', 'ios with --builder mac: an unsigned build for the simulator')
    .option('--local', "ios only: build with Expo's tools on this Mac")
    .option('--json', 'one JSON result, for tools and agents')
    .action(action);
}
