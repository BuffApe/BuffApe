import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { type LatestRelease, readState, updateQuietly } from '../community-state.ts';
import { validHighlights } from './highlights.ts';
import { installedCli } from './upgrade-notes.ts';

/**
 * The version check: at most once a day per computer, ask the registry the product installs from
 * for `@buffcore/cli`'s `latest` manifest (only `latest`, so a prerelease is never offered) and
 * keep the answer in the local state. Off with `APE_UPDATE_CHECK=0`, the state's switch, in CI,
 * and for a product linked to BuffCore's source; without a connection it is skipped quietly.
 */

const DAY = 24 * 60 * 60 * 1000;
const TIMEOUT = 1500;
export const DEFAULT_REGISTRY = 'https://registry.npmjs.org/';

export interface CheckOptions {
  env?: NodeJS.ProcessEnv;
  now?: Date;
  /** The config folder (`configHome()` when absent). */
  home?: string;
  /** Ask now, whatever the cache and the off switches say: a person ran `ape upgrade --check`. */
  fresh?: boolean;
  /** Never ask: only what the last check kept, however old (commands that must not wait). */
  cacheOnly?: boolean;
}

/** The `@buffcore:registry` (`scoped`) and plain `registry` lines of an `.npmrc`. */
function npmrc(file: string): { scoped?: string; plain?: string } {
  try {
    const text = readFileSync(file, 'utf8');
    return {
      scoped: /^\s*@buffcore:registry\s*=\s*(\S+)/m.exec(text)?.[1],
      plain: /^\s*registry\s*=\s*(\S+)/m.exec(text)?.[1],
    };
  } catch {
    return {};
  }
}

/**
 * The registry the product installs `@buffcore/*` from, as npm and pnpm pick it: a
 * `@buffcore:registry` line (the product's `.npmrc`, then the user's) wins; else
 * `npm_config_registry`; else a plain `registry=` line, the product's first; else npm's own.
 */
export function registryFor(root: string, env: NodeJS.ProcessEnv = process.env): string {
  const project = npmrc(join(root, '.npmrc'));
  const user = npmrc(env.NPM_CONFIG_USERCONFIG || join(homedir(), '.npmrc'));
  const found =
    project.scoped ||
    user.scoped ||
    env.npm_config_registry ||
    project.plain ||
    user.plain ||
    DEFAULT_REGISTRY;
  return found.endsWith('/') ? found : `${found}/`;
}

/** Why the automatic check doesn't run here, or null when it may. */
export function checkOff(root: string, env: NodeJS.ProcessEnv, home?: string): string | null {
  if (env.APE_UPDATE_CHECK === '0') return 'APE_UPDATE_CHECK=0';
  if (env.CI && env.CI !== 'false') return 'CI';
  if (!readState(home).versionCheck) return 'switched off';
  // Linked to BuffCore's source (`ape link`, or BuffCore's own checkout): no installed release.
  const cli = installedCli(root);
  if (!cli?.split(sep).includes('node_modules')) return 'linked';
  return null;
}

const repositoryUrl = (repository: unknown): string | null => {
  const url = typeof repository === 'string' ? repository : (repository as { url?: unknown })?.url;
  return typeof url === 'string' ? url : null;
};

/** The registry's `latest` manifest, cut to what the notice reads; null when unreachable. */
async function askRegistry(registry: string): Promise<LatestRelease | null> {
  try {
    const response = await fetch(`${registry}@buffcore%2fcli/latest`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!response.ok) return null;
    const manifest = (await response.json()) as Record<string, unknown>;
    if (typeof manifest.version !== 'string') return null;
    return {
      version: manifest.version,
      highlights: validHighlights(manifest.highlights),
      repository: repositoryUrl(manifest.repository),
    };
  } catch {
    return null;
  }
}

/**
 * The newest release, from the cache when it is under a day old and from the same registry,
 * else from the registry (the answer is kept, a failure too, so an offline computer waits a
 * day). Null when the check is off or nothing is known.
 */
export async function latestRelease(
  root: string,
  options: CheckOptions = {},
): Promise<LatestRelease | null> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  if (!options.fresh && checkOff(root, env, options.home)) return null;
  const registry = registryFor(root, env);
  const cached = readState(options.home).lastCheck;
  const recent =
    cached?.registry === registry && now.getTime() - Date.parse(cached.at) < DAY && !options.fresh;
  if (recent || options.cacheOnly) return cached?.registry === registry ? cached.latest : null;
  const latest = await askRegistry(registry);
  updateQuietly((state) => {
    const kept = state.lastCheck?.registry === registry ? state.lastCheck.latest : null;
    state.lastCheck = { at: now.toISOString(), registry, latest: latest ?? kept };
  }, options.home);
  return latest ?? (cached?.registry === registry ? cached.latest : null);
}
