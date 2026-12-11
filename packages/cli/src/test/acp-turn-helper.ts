/**
 * One bridge turn in-process against the fake (or replay) ACP agent, with a real permission
 * channel answering as told, the turn's record kept and every message in it checked against the
 * SDK's schemas. Tests only.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import type { AcpQuirk } from '../commands/ui/chat/acp/quirks.ts';
import { type AcpSpec, DEFAULT_LIMITS } from '../commands/ui/chat/acp/spec.ts';
import { runAcpTurn } from '../commands/ui/chat/acp/turn.ts';
import {
  openPermissionChannel,
  type PermissionAnswer,
  type PermissionCall,
} from '../commands/ui/chat/permission-channel.ts';
import { schemaProblems } from './acp-schemas.ts';

export const fake = fileURLToPath(new URL('./fake-acp-agent.ts', import.meta.url));
export const replay = fileURLToPath(new URL('./replay-acp-agent.ts', import.meta.url));
const folders: string[] = [];
export const cleanUp = () => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
};

export function folder(name: string): string {
  const made = mkdtempSync(join(tmpdir(), `acp-${name}-`));
  folders.push(made);
  return made;
}

export interface Run {
  scenario: string;
  spec?: Partial<AcpSpec>;
  answer?: (call: PermissionCall) => Promise<PermissionAnswer>;
  stopAfter?: number;
  /** Stops the turn when a bridge line like this is written (an event, not a time). */
  stopOn?: (line: Record<string, unknown>) => boolean;
  /** Stops the turn when the studio is asked. */
  stopOnCall?: boolean;
  treePoll?: number;
  files?: Record<string, string>;
  quirk?: AcpQuirk;
  env?: NodeJS.ProcessEnv;
  answerTimeout?: number;
  /** For a case that sends a message off the schema on purpose. */
  offSchema?: boolean;
  /** Replays this record instead of running the fake agent. */
  replayOf?: string;
}

export function baseSpec(cwd: string, channel: string, args: string[]): AcpSpec {
  return {
    agent: 'fake',
    command: process.execPath,
    args,
    cwd,
    root: cwd,
    session: null,
    history: null,
    mode: 'ask',
    model: null,
    effort: null,
    images: [],
    mcp: null,
    channel,
    hidden: ['.env', 'secrets/'],
    authMethod: null,
    minimumProtocol: 1,
    keys: [],
    env: {},
    limits: { ...DEFAULT_LIMITS },
    record: null,
  };
}

const readJsonl = <T>(path: string): T[] =>
  existsSync(path)
    ? readFileSync(path, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as T)
    : [];

export async function turn(run: Run) {
  const cwd = folder(run.scenario);
  for (const [name, text] of Object.entries(run.files ?? {})) writeFileSync(join(cwd, name), text);
  const calls: PermissionCall[] = [];
  const stop = new AbortController();
  const channel = openPermissionChannel((call) => {
    calls.push(call);
    if (run.stopOnCall) stop.abort();
    return run.answer ? run.answer(call) : Promise.resolve({ allow: false });
  });
  if (run.stopAfter !== undefined) setTimeout(() => stop.abort(), run.stopAfter);
  const lines: Record<string, unknown>[] = [];
  const record = join(folder('record'), 'record.jsonl');
  const args = run.replayOf ? [replay, run.replayOf] : [fake, run.scenario];
  const started = Date.now();
  const code = await runAcpTurn(
    { ...baseSpec(cwd, channel.path, args), record, ...run.spec },
    'Do the thing',
    {
      write: (line) => {
        const value = JSON.parse(line);
        lines.push(value);
        if (run.stopOn?.(value)) stop.abort();
      },
      signal: stop.signal,
      env: run.env ?? process.env,
      grace: 300,
      ...(run.treePoll ? { treePoll: run.treePoll } : {}),
      // The fake agent's orphan scenario waits for a noted descendant before it exits.
      noted: (_agent, descendants) => {
        if (descendants.length) writeFileSync(join(cwd, 'noted.json'), JSON.stringify(descendants));
      },
      ...(run.quirk ? { quirk: run.quirk } : {}),
      ...(run.answerTimeout ? { answerTimeout: run.answerTimeout } : {}),
    },
  );
  channel.close();
  const ms = Date.now() - started;
  const log = readJsonl<{ method: string; params: Record<string, unknown> }>(
    join(cwd, 'acp-log.jsonl'),
  );
  const entries = readJsonl<Record<string, unknown>>(run.spec?.record ?? record);
  if (!run.offSchema && !run.spec?.record) expect(schemaProblems(record)).toEqual([]);
  // Lines after the first: the config line comes first on every turn that opened a session.
  const body = lines[0] && 'config' in lines[0] ? lines.slice(1) : lines;
  return { code, lines, body, calls, cwd, log, ms, record, entries };
}

export const marker = (cwd: string) => existsSync(join(cwd, 'marker.txt'));
