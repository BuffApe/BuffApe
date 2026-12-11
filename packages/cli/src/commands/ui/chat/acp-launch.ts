/**
 * One ACP turn's studio side, around the bridge (`acp/bridge.ts`): only an agent main's committed
 * agents file added runs, read verified (`agents-verified.ts`); the files are noted before launch
 * (`noteTurn`) with main's merges held until the check (`acp-hold.ts`), and checked once the
 * bridge's whole tree has exited (`checkTurn`); every turn opens its permission channel, whose calls
 * the studio decides (`acp-decide.ts`), except a host-launched product's, which opens none so every
 * request is refused. The spec goes in a fresh temp folder removed when the turn closes.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import {
  type AgentTableRow,
  agentRow,
  type Level,
  limitedLevel,
} from '@buffcore/contracts/workbench';
import { loadProduct } from '../../../project.ts';
import { type Repo, verifiedAuthority } from '../../agents-verified.ts';
import { hostGit, localGitEnv } from '../../safe-git.ts';
import { agentEnvironment } from './acp/environment.ts';
import { reapLeftAgents } from './acp/leftovers.ts';
import { type AcpSpec, DEFAULT_LIMITS } from './acp/spec.ts';
import { type AcpTurnState, acpAdapter } from './acp-adapter.ts';
import { decideAcpCall } from './acp-decide.ts';
import { authorityBlocked, holdMain, TurnOpen } from './acp-hold.ts';
import { hostLaunched } from './host-launched.ts';
import { acpWords } from './parse-acp.ts';
import type { AskTurn } from './permission-ask.ts';
import { openPermissionChannel } from './permission-channel.ts';
import { isPlanning } from './permissions.ts';
import { resolveAgent, turnEnvironment } from './process.ts';
import { chatError } from './prompt.ts';
import { resolveShim } from './shims.ts';
import { message } from './store.ts';
import { noteTurn, type TurnNote } from './turn-check.ts';
import type { Active } from './turn-state.ts';

export { ACP_BRIDGE } from './acp-bridge-path.ts';

export interface AcpRun {
  folder: string;
  state: AcpTurnState;
  note: TurnNote;
  /** Set when a question or mode change was refused on Autopilot with Never ask. */
  failed?: boolean;
  /** The level the turn's calls are decided at now: at most Guide while it may act unasked. */
  level: () => Level;
  /** Ends the turn's studio side: its channel, main's hold and the spec's folder. */
  close: () => void;
  /** The spec's parts the launch fills in from the per-work choice. */
  spec: Omit<AcpSpec, 'model' | 'effort' | 'session' | 'images'>;
}

const envValue = (env: NodeJS.ProcessEnv, name: string) =>
  Object.entries(env).find(([key]) => key.toUpperCase() === name)?.[1];

/** The agent's executable outside the product, as `resolveAgent` finds it; npm shims resolved. */
export function acpCommand(
  row: AgentTableRow,
  root: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } {
  const search = { PATH: envValue(env, 'PATH') ?? '', APPDATA: envValue(env, 'APPDATA') };
  const file = resolveAgent(row.bin, root, search, platform);
  if (!file) throw chatError('chat.unavailable', { agent: row.id });
  const acp = [...(row.acp ?? [])];
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(file)) return { command: file, args: acp };
  const shim = resolveShim(file);
  if (!shim) throw chatError('chat.unavailable', { agent: row.id });
  return { command: shim.file, args: [...shim.args, ...acp] };
}

/** The `ape` MCP server as the product's `.mcp.json` gives it, with an absolute command. */
function apeServer(root: string): AcpSpec['mcp'] {
  try {
    const servers = JSON.parse(readFileSync(join(root, '.mcp.json'), 'utf8')).mcpServers;
    const ape = servers?.ape;
    if (typeof ape?.command !== 'string' || !Array.isArray(ape.args)) return null;
    const args = ape.args.filter((arg: unknown): arg is string => typeof arg === 'string');
    const command = isAbsolute(ape.command)
      ? ape.command
      : resolveAgent(ape.command, root, { PATH: envValue(process.env, 'PATH') ?? '' });
    return command ? { name: 'ape', command, args } : null;
  } catch {
    return null;
  }
}

/** The product's hidden list plus the studio's own records the agent never names. */
async function hiddenPaths(root: string): Promise<string[]> {
  let listed: string[] = [];
  try {
    const agents = (await loadProduct(root)).agents as { hidden?: unknown } | undefined;
    if (Array.isArray(agents?.hidden))
      listed = agents.hidden.filter((path): path is string => typeof path === 'string');
  } catch {
    /* A product without a loadable config hides only the studio's records. */
  }
  return [...listed, '.ape/chats/**', '.ape/comments/**'];
}

const history = (run: Active) =>
  run.chat.messages
    .filter((m) => m.from !== 'system' && !m.comment && m.text)
    .map((m) => `${m.from === 'you' ? 'Person' : 'Agent'}: ${m.text}`)
    .join('\n\n') || null;

/** The repository, found once at studio start before any agent: its real top and git folder. */
export async function studioRepo(root: string): Promise<Repo | undefined> {
  try {
    const args = ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'];
    const [top, gitDir] = (await hostGit(root, args, { env: localGitEnv, timeout: 10_000 }))
      .trim()
      .split(/\r?\n/);
    return top && gitDir ? { top: await realpath(top), gitDir: await realpath(gitDir) } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Takes the note with main's merges held; throws a chat error, holding nothing, when it can't or
 * while another ACP turn is open in the repository.
 */
async function noted(run: Active, root: string, repo: Repo, env: Record<string, string>) {
  const hold = await holdMain(repo.gitDir).catch((error: unknown) => {
    throw error instanceof TurnOpen ? chatError('chat.turnOpen') : error;
  });
  // A check that could not finish while the hold waited: the turn doesn't open.
  if (authorityBlocked(root)) {
    hold.close();
    throw chatError('chat.checkUnfinished');
  }
  try {
    const note = await noteTurn({ root, folder: run.tree, work: run.chat.work, env, repo });
    hold.noted(note);
    return { note, hold };
  } catch {
    hold.close();
    throw chatError('chat.noteFailed');
  }
}

/**
 * Prepares an ACP turn; throws a chat error, starting nothing, when the turn may not run. `repo` is
 * the repository found at studio start (`studioRepo`).
 */
export async function openAcpTurn(
  run: Active,
  root: string,
  repo: Repo | undefined,
  save: () => void,
): Promise<AcpRun> {
  const row = agentRow(run.chat.agent);
  if (!repo) throw chatError('chat.noteFailed');
  const authority = await verifiedAuthority(root, repo);
  if (authority.blocked) throw chatError('chat.checkUnfinished');
  if (authority.unverified) throw chatError('chat.unverified');
  if (!authority.added.includes(row.id)) throw chatError('chat.notAdded', { agent: row.name });
  const { command, args } = acpCommand(row, root);
  const bridgeEnv = turnEnvironment(process.env, root);
  const env = agentEnvironment(bridgeEnv, { keys: [...(row.keys ?? [])], env: { ...row.env } });
  const { note, hold } = await noted(run, root, repo, env);
  const state: AcpTurnState = {};
  // Outside the container, an agent that may act without asking runs at most at Guide: one that
  // asks unreliably, or once a config line says so (none yet counts as may not ask).
  const unreliable = row.asks === 'unreliably' && !run.contained;
  if (unreliable) message(run.chat, 'system', acpWords('acp.line.unreliable'));
  // Not on Autopilot yet: at most at Review, in or out of the container.
  const ceiling = limitedLevel(authority.level, 'review');
  if (authority.level === 'auto') message(run.chat, 'system', acpWords('acp.line.review'));
  const capped = () =>
    !run.contained && (unreliable || state.mayAct === true || state.configured !== true);
  const folder = mkdtempSync(join(tmpdir(), 'ape-acp-'));
  const closed = new AbortController();
  const ask: AskTurn = { chat: run.chat, folder: run.tree, allowed: [], product: root, save };
  const acp: AcpRun = {
    folder,
    state,
    note,
    level: () => (capped() ? limitedLevel(ceiling, 'guide') : ceiling),
    close: () => {},
    spec: {
      agent: row.id,
      command,
      args,
      cwd: run.tree,
      root,
      history: run.chat.session ? history(run) : null,
      mode: isPlanning(run.chat.work) ? 'plan' : 'ask',
      mcp: apeServer(root),
      // A host-launched product opens no channel: the bridge's calls find nobody, so all refuse.
      channel: join(folder, 'no-channel'),
      hidden: await hiddenPaths(root),
      authMethod: null,
      minimumProtocol: 1,
      keys: [...(row.keys ?? [])],
      env: { ...row.env },
      limits: { ...DEFAULT_LIMITS },
      record: null,
    },
  };
  const channel = hostLaunched(root)
    ? undefined
    : openPermissionChannel((call) =>
        decideAcpCall(call, {
          work: run.chat.work,
          root,
          folder: run.tree,
          level: acp.level(),
          neverAsk: authority.neverAsk,
          capped,
          ask,
          closed: closed.signal,
          fail: () => {
            acp.failed = true;
          },
        }),
      );
  if (channel) acp.spec.channel = channel.path;
  run.asks = ask;
  acp.close = () => {
    closed.abort();
    channel?.close();
    hold.close();
    if (run.asks === ask) delete run.asks;
    rmSync(folder, { recursive: true, force: true });
  };
  return acp;
}

/** The adapter for this turn, sharing the turn's state. */
export const acpTurnAdapter = (run: Active) => acpAdapter(run.chat.agent, run.acp?.state ?? {});

/** Writes the whole spec beside nothing else in the turn's temp folder; returns its path. */
export function writeAcpSpec(
  acp: AcpRun,
  choice: { model?: string; effort?: string; session?: string },
  images: AcpSpec['images'],
  record: string,
): string {
  const spec: AcpSpec = {
    ...acp.spec,
    model: choice.model ?? null,
    effort: choice.effort ?? null,
    session: choice.session ?? null,
    images,
    record,
  };
  const path = join(acp.folder, 'spec.json');
  writeFileSync(path, JSON.stringify(spec));
  return path;
}

export { reapLeftAgents };
