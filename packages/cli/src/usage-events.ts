import { arch, platform } from 'node:os';
import { AGENTS, filesRange, secondsRange } from '@buffcore/analytics';
import { setSurface, sharing, track } from './usage.ts';
import { BUFFCORE_RELEASE } from './version.ts';

/**
 * The events whose values take a few steps to find (C7), so each hook point stays one line. Each
 * looks only when sharing is on. The git and agents-file reads load when used, so `ape create`
 * (which times itself here) does not load git.
 */

const SYSTEMS: Record<string, 'windows' | 'macos' | 'linux'> = {
  win32: 'windows',
  darwin: 'macos',
  linux: 'linux',
};

/** An agent's key as the list names it: a known one, `acp` for any other. */
export const agentKind = (name: string) => {
  const key = name === 'claude' ? 'claude-code' : name;
  return (AGENTS as readonly string[]).includes(key) ? (key as (typeof AGENTS)[number]) : 'acp';
};

/** `studio_opened`, once the studio's server is up; it makes this process's events `studio`. */
export async function studioOpened(root: string): Promise<void> {
  setSurface('studio');
  if (!sharing()) return;
  // No main checkout or no agents file: the event still goes, with no agent and the first level.
  const file = await Promise.resolve()
    .then(async () => {
      const { mainAgentsRoot, readAgentsFile } = await import('./commands/agents-file.ts');
      return readAgentsFile(mainAgentsRoot(root));
    })
    .catch(() => null);
  const processor = arch();
  track('studio_opened', {
    version: BUFFCORE_RELEASE,
    system: SYSTEMS[platform()] ?? 'other',
    processor: processor === 'x64' || processor === 'arm64' ? processor : 'other',
    node: Number(process.versions.node.split('.')[0]),
    agent: file?.default ? agentKind(file.default) : 'none',
    level: file?.level ?? 'guide',
  });
}

/** `create_finished { ok, seconds }`, timed from `started`; once, however often it is called. */
export const finishedAfter = (started: number) => {
  let done = false;
  return (ok: boolean) => {
    if (done) return;
    done = true;
    track('create_finished', { ok, seconds: secondsRange((Date.now() - started) / 1000) });
  };
};

/** `change_merged { files }`: how many files the merge commit changed, as a range. */
export async function changeMerged(
  root: string,
  result: { ok: boolean; commit?: string },
): Promise<void> {
  if (!result.ok || !result.commit || !sharing()) return;
  const { hostGit } = await import('./commands/safe-git.ts');
  const diff = await hostGit(root, ['diff', '--name-only', `${result.commit}^1`, result.commit], {
    timeout: 10_000,
  }).catch(() => null);
  if (diff === null) return;
  track('change_merged', { files: filesRange(diff.split('\n').filter(Boolean).length) });
}

const range = (started: number, now = Date.now()) => secondsRange((now - started) / 1000);

/** `agent_turn_finished`: the agent, how it ended and how long it took; never what was said. */
export const turnFinished = (agent: string, started: number, failed: boolean, stopped: boolean) =>
  track('agent_turn_finished', {
    agent: agentKind(agent),
    ok: !failed,
    seconds: range(started),
    stopped,
  });

/** `agent_connected`, when a person adds an agent in the studio (`refused`: it was not saved). */
export function agentConnected(
  assignment: { role: string; agent: string | null; on?: boolean },
  refused?: string,
) {
  if (assignment.role === 'added' && assignment.on && assignment.agent)
    track('agent_connected', { agent: agentKind(assignment.agent), ok: !refused });
}

/**
 * `preview_started { ok, seconds, target: 'web' }` for one start of the studio's preview: the first
 * answer says whether the app answered (`true`) or its process ended first (`false`); later ones are
 * ignored.
 */
export function previewWatch(started: number, now: () => number = Date.now) {
  let told = false;
  return (ok: boolean) => {
    if (told) return;
    told = true;
    track('preview_started', { ok, seconds: range(started, now()), target: 'web' });
  };
}
