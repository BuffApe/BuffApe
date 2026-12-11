import type { ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import type { FoundAgent } from '@buffcore/contracts/workbench';
import { findRoot } from '../../../project.ts';
import { type Start, stopTree } from '../runner.ts';
import { AGENT_DEFS, type AgentDef } from './defs.ts';
import { agentStart } from './process.ts';

interface Probe {
  code: number | null;
  missing: boolean;
  output: string;
}

function probe(
  def: AgentDef,
  args: readonly string[],
  capture: boolean,
  start: Start,
): Promise<Probe> {
  return new Promise((resolve) => {
    let output = '';
    let finished = false;
    const done = (code: number | null, missing = false) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ code, missing, output });
    };
    let child: ChildProcess;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      child = start(
        { program: 'pnpm', args: ['exec', def.bin, ...args], json: false },
        process.cwd(),
      );
    } catch (error) {
      done(null, (error as NodeJS.ErrnoException).code === 'ENOENT');
      return;
    }
    timer = setTimeout(() => {
      stopTree(child, true);
      done(null);
    }, 10_000);
    child.stdout?.on('data', (chunk: Buffer) => {
      if (capture) output = `${output}${chunk}`.slice(0, 512);
    });
    // Drain without retaining or interpreting sign-in output (including stderr).
    child.stderr?.resume();
    child.once('error', (error: NodeJS.ErrnoException) => done(null, error.code === 'ENOENT'));
    child.once('close', (code) => done(code, code === 9009));
  });
}

function supported(version: string, minimum: string | null): boolean {
  if (!minimum) return true;
  const actual = version.split('.').map(Number);
  const required = minimum.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (actual[i] !== required[i]) return (actual[i] ?? 0) > (required[i] ?? 0);
  }
  return true;
}

/** An ACP agent: on PATH and on this system, at least its minimum; sign-in shows on its first turn. */
async function findAcp(
  def: AgentDef,
  start: Start,
  platform: NodeJS.Platform,
): Promise<FoundAgent> {
  if (def.os && !def.os.includes(platform)) return { id: def.id, state: 'missing' };
  const result = await probe(def, def.version, true, start);
  if (result.missing) return { id: def.id, state: 'missing' };
  const version = /(?:^|\D)(\d+\.\d+\.\d+)\b/.exec(result.output)?.[1];
  if (version && !supported(version, def.minimum)) return { id: def.id, state: 'old', version };
  return { id: def.id, state: 'ready', ...(version ? { version } : {}) };
}

async function find(def: AgentDef, start: Start, platform: NodeJS.Platform): Promise<FoundAgent> {
  if (def.acp) return findAcp(def, start, platform);
  const result = await probe(def, def.version, true, start);
  if (result.missing) return { id: def.id, state: 'missing' };
  const version = /(?:^|\D)(\d+\.\d+\.\d+)\b/.exec(result.output)?.[1];
  if (result.code !== 0) return { id: def.id, state: 'signin', ...(version ? { version } : {}) };
  if (!version || !supported(version, def.minimum))
    return { id: def.id, state: 'old', ...(version ? { version } : {}) };
  const status = def.status
    ? await probe(def, def.status, false, start)
    : { code: 0, missing: false };
  const setup =
    def.id === 'codex' && process.platform === 'win32' && !status.missing && !(await codexSetup());
  return {
    id: def.id,
    version,
    state: status.missing ? 'missing' : setup ? 'setup' : status.code === 0 ? 'ready' : 'signin',
  };
}

/** Recognize the simple native setup Codex saves; unfamiliar TOML stays unknown. */
function elevated(config: string): boolean {
  // Don't interpret settings inside multiline strings as real tables or assignments.
  if (/"""|'''/.test(config)) return false;
  let section = '';
  const values: string[] = [];
  for (const line of config.split(/\r?\n/)) {
    const table = /^\s*\[([^\]]+)\]\s*(?:#.*)?$/.exec(line);
    if (table) section = table[1] ?? '';
    else if (/^\s*\[/.test(line)) return false;
    const key = section === 'windows' ? 'sandbox' : section === '' ? 'windows\\.sandbox' : null;
    if (!key || !new RegExp(`^\\s*${key}\\s*=`).test(line)) continue;
    const value = new RegExp(`^\\s*${key}\\s*=\\s*(["'])([^"']*)\\1\\s*(?:#.*)?$`).exec(line);
    if (!value) return false;
    values.push(value[2] ?? '');
  }
  return values.length === 1 && values[0] === 'elevated';
}

async function codexSetup(): Promise<boolean> {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  if (!isAbsolute(home)) return false;
  try {
    return elevated(await readFile(join(home, 'config.toml'), 'utf8'));
  } catch {
    return false;
  }
}

/** The same check at once, for a fresh Codex turn (fresh-codex.ts): Codex's config only. */
export function codexElevated(): boolean {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  if (!isAbsolute(home)) return false;
  try {
    return elevated(readFileSync(join(home, 'config.toml'), 'utf8'));
  } catch {
    return false;
  }
}

/** Fixed CLI probes and Codex's config only, never sign-in files. */
export function findAgents(
  start?: Start,
  root = findRoot(),
  platform: NodeJS.Platform = process.platform,
): Promise<FoundAgent[]> {
  const launch = start ?? agentStart(root);
  return Promise.all(AGENT_DEFS.map((def) => find(def, launch, platform)));
}
