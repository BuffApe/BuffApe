// `ape build ios --builder buffape|expo|mac`. The builder comes from --builder, else
// APE_IOS_BUILDER, else BuffApe's cloud (BC-D28). `expo` is Expo's build service with the person's
// own Expo login and Apple account (BuffCore never signs in for anyone); `--local` builds with
// Expo's tools on this Mac instead (`eas build --local`). `mac` sends the commit to a Mac running
// BuffCore's build agent (mac.ts).
import { join } from 'node:path';
import { type BuildOnAgent, buildOnMac } from './mac.ts';
import { quote, type Runner } from './runner.ts';
import { phoneLeaks } from './scan.ts';
import type { Target } from './target.ts';
import type { Step } from './web.ts';

export const BUILDERS = ['buffape', 'expo', 'mac'] as const;
export type Builder = (typeof BUILDERS)[number];

export interface IosOptions {
  local?: boolean;
  json?: boolean;
  builder?: string;
  simulator?: boolean;
}

/** The builder a build uses, or an error saying why the options don't fit. */
export function builderOf(options: IosOptions): Builder {
  const named = options.builder ?? (options.local ? 'expo' : process.env.APE_IOS_BUILDER);
  const builder = (named || 'buffape') as Builder;
  if (!BUILDERS.includes(builder))
    throw new Error(`There is no "${builder}" builder: --builder buffape, expo or mac.`);
  if (options.local && builder !== 'expo')
    throw new Error("--local builds with Expo's tools on this Mac: it goes with --builder expo.");
  if (builder === 'buffape')
    throw new Error(
      "BuffApe's iOS builds aren't open yet. Build with your own Expo account (--builder expo) or your own Mac running BuffCore's build agent (--builder mac), or set APE_IOS_BUILDER to one of them.",
    );
  if (options.simulator && builder !== 'mac') throw new Error('--simulator is for --builder mac.');
  return builder;
}

/** The builds' links in what `eas build --json` printed: one per build. */
export function buildUrls(stdout: string): string[] {
  try {
    const builds = JSON.parse(stdout) as { artifacts?: { buildUrl?: string } }[];
    return [builds].flat().flatMap((b) => (b.artifacts?.buildUrl ? [b.artifacts.buildUrl] : []));
  } catch {
    return [];
  }
}

export async function buildIos(
  target: Target,
  run: Runner,
  options: IosOptions,
  platform: NodeJS.Platform = process.platform,
  agent?: BuildOnAgent,
): Promise<Step> {
  const app = target.app;
  if (!app) throw new Error(`No Expo app in ${target.root} (app/ or apps/app/).`);
  if (builderOf(options) === 'mac')
    return buildOnMac({ ...target, app }, run, Boolean(options.simulator), agent);
  if (options.local && platform !== 'darwin')
    throw new Error(
      "A build with Xcode needs a Mac, and this computer isn't one. Drop --local to build on Expo's build service.",
    );
  const cwd = app;
  if (run('eas --version', { cwd, capture: true, minutes: 1 }).code !== 0)
    throw new Error(
      "Expo's eas command isn't installed. Install it (npm install --global eas-cli), sign in with your own Expo account (eas login), then run ape build ios again.",
    );
  if (!process.env.EXPO_TOKEN && run('eas whoami', { cwd, capture: true, minutes: 1 }).code !== 0)
    throw new Error(
      "You aren't signed in to Expo. Sign in with your own account (eas login, or EXPO_TOKEN for a machine), then run ape build ios again.",
    );

  const leak = await phoneLeaks(target, app, 'ios', run);
  if (leak) return { outputs: [], error: leak };
  const ipa = join(target.folder, 'ios', `${target.name}.ipa`);
  const command = [
    'eas build --platform ios --wait',
    ...(options.json ? ['--non-interactive --json'] : []),
    ...(options.local ? [`--local --output ${quote(ipa)}`] : []),
  ].join(' ');
  const result = run(command, {
    cwd,
    capture: Boolean(options.json),
    interactive: !options.json,
    minutes: 120,
  });
  if (result.code !== 0)
    return { outputs: [], error: "The iOS build failed: see what Expo's eas said above." };
  return { outputs: options.local ? [ipa] : buildUrls(result.stdout) };
}
