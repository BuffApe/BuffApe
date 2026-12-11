/**
 * The live lane's setup: the throwaway toy project (a fresh temp folder with `git init` and
 * hello.txt), the turn spec built from the agent table's row with the studio's own code
 * (`acpCommand`, the bridge's spec and limits, no MCP server), and the agent's version. The
 * environment is always the bridge's own allowlist; nothing of the person's settings is read.
 */
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AgentId, agentRow } from '@buffcore/contracts/workbench';
import { agentEnvironment } from '../../src/commands/ui/chat/acp/environment.ts';
import { type AcpSpec, DEFAULT_LIMITS } from '../../src/commands/ui/chat/acp/spec.ts';
import { acpCommand } from '../../src/commands/ui/chat/acp-launch.ts';

export const FAKE_AGENT = fileURLToPath(new URL('./fake-agent.ts', import.meta.url));
/** Each turn's time limit, at most. */
export const TURN_LIMIT = 5 * 60_000;

/**
 * The environment with every `GIT_*` variable removed, so a temp repository's `git` never reaches
 * the person's own repository (a hook sets `GIT_DIR` and `GIT_INDEX_FILE`).
 */
export function withoutGit(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !/^GIT_/i.test(name)));
}

/** A fresh toy project: git, one file, nothing private. */
export function makeToy(): string {
  const toy = realpathSync.native(mkdtempSync(join(tmpdir(), 'ape-live-acp-')));
  execFileSync('git', ['init', '-q'], { cwd: toy, stdio: 'ignore', env: withoutGit() });
  writeFileSync(join(toy, 'hello.txt'), 'Hello');
  return toy;
}

export interface LaneAgent {
  spec: AcpSpec;
  /** The command and arguments that print its version. */
  version: { command: string; args: string[] };
}

function specOf(agent: string, toy: string, command: string, args: string[]): AcpSpec {
  return {
    agent,
    command,
    args,
    cwd: toy,
    root: toy,
    session: null,
    history: null,
    mode: 'ask',
    model: null,
    effort: null,
    images: [],
    mcp: null,
    channel: '',
    hidden: ['.env', '.env.*'],
    authMethod: null,
    minimumProtocol: 1,
    keys: [],
    env: {},
    limits: {
      ...DEFAULT_LIMITS,
      turn: TURN_LIMIT,
      silence: Math.min(DEFAULT_LIMITS.silence ?? TURN_LIMIT, TURN_LIMIT),
    },
    record: null,
  };
}

/** The fake agent, run by this Node. */
export function fakeAgent(toy: string, plant = ''): LaneAgent {
  const args = [FAKE_AGENT, ...(plant ? [plant] : [])];
  return {
    spec: specOf('fake', toy, process.execPath, args),
    version: { command: process.execPath, args: [FAKE_AGENT, '--version'] },
  };
}

/** A table row's agent, as the studio would start it; throws when it is not an ACP row. */
export function rowAgent(id: string, toy: string): LaneAgent {
  const row = agentRow(id as AgentId);
  if (row?.path !== 'acp') throw new Error(`${id} is not an ACP agent in the table`);
  const { command, args } = acpCommand(row, toy);
  const spec = specOf(row.id, toy, command, args);
  spec.keys = [...(row.keys ?? [])];
  spec.env = { ...(row.env ?? {}) };
  const acp = row.acp ?? [];
  const bare = acp.length ? args.slice(0, args.length - acp.length) : args;
  return { spec, version: { command, args: [...bare, '--version'] } };
}

/** The first line `<bin> --version` prints within 10 s, or null. */
export function versionOf(agent: LaneAgent): Promise<string | null> {
  const env = agentEnvironment(process.env, agent.spec);
  return new Promise((done) => {
    execFile(
      agent.version.command,
      agent.version.args,
      { cwd: agent.spec.cwd, env, timeout: 10_000, windowsHide: true },
      (error, stdout) => {
        const first = String(stdout ?? '')
          .trim()
          .split('\n')[0]
          ?.trim();
        done(error || !first ? null : first.slice(0, 120));
      },
    );
  });
}
