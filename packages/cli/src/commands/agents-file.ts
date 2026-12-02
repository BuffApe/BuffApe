import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  type AgentChoice,
  type AgentId,
  type AgentsFile,
  agentsFileSchema,
  type FoundAgent,
  limitedLevel,
  WORK,
  type Work,
} from '@buffcore/contracts/workbench';
import { parse, stringify } from 'yaml';
import { AGENTS_FILE_LIMIT, type AgentsFileBytes, mainAgentsFile } from './agents-main-file.ts';
import { MAIN_REF, mainCheckoutIn } from './main-ref.ts';
import { modelForAgent, modelTakeoverNotice, turnOverrides } from './ui/chat/turn-overrides.ts';

/** Model provenance kept in memory, outside the agents file's YAML schema. */
export type AgentSettings = AgentsFile & {
  modelAgent?: Partial<Record<Work, AgentId>>;
  workingModel?: AgentsFile['model'];
};

const FRONT = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** One choice for the workbench, CLI and MCP. Validation warns about the effective coder. */
export function agentFor(
  work: Work | 'loop',
  settings: AgentSettings,
  found: readonly FoundAgent[],
  running?: AgentId,
): AgentChoice {
  const asked = (work === 'loop' ? undefined : settings.work[work]) ?? settings.default;
  const unavailable =
    asked !== settings.default && !found.some((a) => a.id === asked && a.state === 'ready');
  const agent = running ?? (unavailable ? settings.default : asked);
  const tookOver = agent !== asked;
  const sameAsCoder = work === 'validation' && agent === agentFor('coding', settings, found).agent;
  const owner = work === 'loop' ? undefined : settings.modelAgent?.[work];
  const matches = agent === owner;
  const requested = (work === 'loop' || !matches ? undefined : settings.model?.[work]) ?? 'auto';
  const model = modelForAgent(agent, requested);
  const chosen =
    work === 'loop' ? undefined : (owner ? settings.model : settings.workingModel)?.[work];
  const takeover =
    !matches && chosen && chosen !== 'auto' ? modelTakeoverNotice(agent, owner) : undefined;
  const effort = (work === 'loop' ? undefined : settings.effort?.[work]) ?? 'auto';
  const notice = [takeover, turnOverrides(agent, { model: requested, effort }).notice]
    .filter(Boolean)
    .join(' ');
  return { agent, model, effort, asked, tookOver, sameAsCoder, ...(notice ? { notice } : {}) };
}

async function readText(root: string): Promise<string | null> {
  try {
    return await readFile(join(root, 'plan', 'agents.md'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export function parseAgentsFile(text: string): AgentsFile {
  try {
    const front = FRONT.exec(text);
    if (!front) throw new Error('agents_file_invalid');
    const data = parse(front[1] as string);
    for (const field of ['model', 'effort']) {
      const values = data?.[field];
      if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
      for (const [work, value] of Object.entries(values))
        if (typeof value === 'string' && value.toLowerCase() === 'auto') values[work] = 'auto';
    }
    return agentsFileSchema.parse(data);
  } catch {
    // Do not include YAML values or the file's body in errors.
    throw new Error('agents_file_invalid');
  }
}

/** Committed settings as every reader of a commit or tree reads them, the save guard included. */
export function parseCommittedAgents(text: string): AgentsFile {
  if (Buffer.byteLength(text) > AGENTS_FILE_LIMIT) throw new Error('agents_file_invalid');
  return parseAgentsFile(text);
}

export async function readAgentsFile(root: string): Promise<AgentsFile | null> {
  const text = await readText(root);
  return text === null ? null : parseAgentsFile(text);
}

/** Only main's committed settings grant authority; missing or damaged settings ask the person. */
export function committedLevel(root: string): AgentsFile['level'] {
  return committedAgents(root)?.level ?? 'guide';
}

function committedAgents(root: string): AgentsFile | undefined {
  try {
    const text = execFileSync(
      'git',
      ['--no-optional-locks', 'show', `${MAIN_REF}:./plan/agents.md`],
      {
        cwd: root,
        encoding: 'utf8',
        stdio: 'pipe',
        windowsHide: true,
        timeout: 10_000,
        maxBuffer: AGENTS_FILE_LIMIT,
      },
    );
    return parseCommittedAgents(text);
  } catch {
    return undefined;
  }
}

/** The path of main's registered checkout in `git worktree list --porcelain -z`. */
function mainCheckout(list: string): string {
  const path = mainCheckoutIn(list);
  if (!path) throw new Error('agents_file_invalid');
  return path;
}

/** Find the product in main's registered checkout, never in an agent's change worktree. */
export function mainAgentsRoot(root: string): string {
  const git = (args: string[]) =>
    execFileSync('git', ['--no-optional-locks', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
      windowsHide: true,
      timeout: 10_000,
    });
  const path = mainCheckout(git(['worktree', 'list', '--porcelain', '-z']));
  return join(path, git(['rev-parse', '--show-prefix']).trim());
}

/** A pending downgrade limits authority immediately; only committed main can grant more. */
export function effectiveLevel(root: string): AgentsFile['level'] {
  const committed = committedLevel(root);
  let working: AgentsFile['level'] = 'guide';
  try {
    working = parseAgentsFile(
      readFileSync(join(mainAgentsRoot(root), 'plan/agents.md'), 'utf8'),
    ).level;
  } catch {
    // An unreadable draft grants no additional authority.
  }
  return limitedLevel(committed, working);
}

/** "Never ask" holds only on Autopilot, on in main's commit and in the working copy alike. */
export const neverAsk = (committed?: AgentsFile, working?: AgentsFile): boolean =>
  committed?.level === 'auto' &&
  committed.neverAsk === true &&
  working?.level === 'auto' &&
  working.neverAsk === true;

/** Whether "Never ask" is in effect for a launch now; anything unreadable leaves it off. */
export function effectiveNeverAsk(root: string): boolean {
  try {
    const working = parseAgentsFile(
      readFileSync(join(mainAgentsRoot(root), 'plan/agents.md'), 'utf8'),
    );
    return neverAsk(committedAgents(root), working);
  } catch {
    return false;
  }
}

const gitAsync = promisify(execFile);
const asyncGit = async (root: string, args: string[], maxBuffer?: number) =>
  (
    await gitAsync('git', ['--no-optional-locks', ...args], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10_000,
      maxBuffer,
    })
  ).stdout;

/** A Git call that never ran or was killed (a timeout) failed; a non-zero exit is an answer. */
function failedRun(error: unknown): boolean {
  const { code, killed } = error as { code?: unknown; killed?: boolean };
  return (
    killed === true || (typeof code === 'string' && code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
  );
}

/** Model and effort come from main. A prior read lets who compare the same contents. */
export async function committedOverrides(
  root: string,
  settings: AgentsFile,
  committed?: AgentsFileBytes,
): Promise<AgentSettings> {
  const bytes = committed ?? (await mainAgentsFile(root));
  let saved: AgentsFile | undefined;
  try {
    if (Buffer.isBuffer(bytes)) saved = parseCommittedAgents(bytes.toString('utf8'));
  } catch {
    // A damaged committed file supplies no overrides.
  }
  const modelAgent = saved
    ? Object.fromEntries(WORK.map((work) => [work, saved.work[work] ?? saved.default]))
    : undefined;
  return {
    ...settings,
    model: saved?.model,
    effort: saved?.effort,
    modelAgent,
    workingModel: settings.model,
  };
}

/**
 * Main's committed level and the level in effect, both from one read of main and one of its
 * checkout, without blocking the event loop (the studio state polls this every second). Same
 * safe fallbacks as `committedLevel` and `effectiveLevel`: damaged settings resolve as guide.
 * Nothing is kept between calls, so a moved main shows on the next read. With `strict` (the
 * studio's cache), a Git call that could not run or timed out rejects instead of answering guide,
 * so the caller can tell a failed read from damaged or missing settings.
 */
export async function agentLevels(
  root: string,
  withCommit = false,
  strict = false,
): Promise<{
  committed: AgentsFile['level'];
  effective: AgentsFile['level'];
  neverAsk: boolean;
  commit?: string;
}> {
  let unread = false;
  const read = (args: string[], maxBuffer?: number) =>
    asyncGit(root, args, maxBuffer).catch((error: unknown) => {
      if (failedRun(error)) unread = true;
      throw error;
    });
  let commit = withCommit
    ? await asyncGit(root, ['rev-parse', MAIN_REF])
        .then((text) => text.trim())
        .catch(() => undefined)
    : undefined;
  const committed = read(['show', `${commit ?? MAIN_REF}:./plan/agents.md`], AGENTS_FILE_LIMIT)
    .then((text) => parseCommittedAgents(text))
    .catch((): undefined => {
      commit = undefined;
    });
  const working = Promise.all([
    read(['worktree', 'list', '--porcelain', '-z']),
    read(['rev-parse', '--show-prefix']),
  ])
    .then(async ([list, prefix]) => {
      const text = await readFile(
        join(mainCheckout(list), prefix.trim(), 'plan/agents.md'),
        'utf8',
      );
      return parseAgentsFile(text);
    })
    // An unreadable draft grants no additional authority.
    .catch((): undefined => undefined);
  const [saved, draft] = await Promise.all([committed, working]);
  if (strict && unread) throw new Error('levels_unread');
  const level = saved?.level ?? 'guide';
  return {
    committed: level,
    effective: limitedLevel(level, draft?.level ?? 'guide'),
    neverAsk: neverAsk(saved, draft),
    ...(commit ? { commit } : {}),
  };
}

/** Writes the front matter only; the file's body is kept. */
export async function writeAgentsFile(root: string, file: AgentsFile): Promise<void> {
  const content = await agentsFileText(root, file);
  await mkdir(join(root, 'plan'), { recursive: true });
  await writeFile(join(root, 'plan', 'agents.md'), content, 'utf8');
}

/** Prepare the same front matter without publishing a draft. */
export async function agentsFileText(root: string, file: AgentsFile): Promise<string> {
  const valid = agentsFileSchema.parse(file);
  const text = await readText(root);
  const body = text === null ? '' : text.slice(FRONT.exec(text)?.[0].length ?? 0);
  const newline = text?.includes('\r\n') ? '\r\n' : '\n';
  const front = `---\n${stringify(valid)}---\n`.replaceAll('\n', newline);
  return `${front}${body}`;
}
