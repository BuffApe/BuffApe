import { isAbsolute, relative } from 'node:path';
import type { Chat, FoundAgent, Level } from '@buffcore/contracts/workbench';
import { agentName } from '../../agent-names.ts';
import {
  type AgentSettings,
  agentFor,
  committedOverrides,
  readAgentsFile,
} from '../../agents-file.ts';
import { acpAdapter } from './acp-adapter.ts';
import { type ChatImage, isAcpAgent } from './defs.ts';
import { claudeAdapter } from './parse-claude.ts';
import { codexAdapter } from './parse-codex.ts';
import { opencodeAdapter } from './parse-opencode.ts';
import { type ChatAdapter, chatError, t } from './prompt.ts';
import { message } from './store.ts';
import type { TurnGuard } from './turn-guard.ts';
import { prepareSelection } from './turn-selection.ts';
import type { Active } from './turn-state.ts';

export const adapterFor = (id: Chat['agent']) =>
  id === 'claude'
    ? claudeAdapter()
    : id === 'codex'
      ? codexAdapter()
      : id === 'opencode'
        ? opencodeAdapter()
        : isAcpAgent(id)
          ? acpAdapter(id)
          : null;

/** Codex splits image values on commas, including commas in a product's folder name. */
export function turnImages({
  chat,
  tree,
  images,
}: {
  chat: Chat;
  tree: string;
  images: ChatImage[];
}): ChatImage[] {
  if (chat.agent !== 'codex') return images;
  return images.map((image) => {
    const path = relative(tree, image.path);
    if (isAbsolute(path) || path.includes(',')) throw chatError('chat.imagePath');
    return { ...image, path };
  });
}

export async function turnChoices(
  root: string,
  detect: () => Promise<FoundAgent[]>,
): Promise<{ settings: AgentSettings; found: FoundAgent[] }> {
  const settings = (await readAgentsFile(root)) ?? { default: 'claude', work: {}, level: 'guide' };
  return { settings: await committedOverrides(root, settings), found: await detect() };
}

export async function selectTurnAgent(
  run: Active,
  root: string,
  detect: () => Promise<FoundAgent[]>,
): Promise<void> {
  const choices = await turnChoices(root, detect);
  Object.assign(run, choices);
  const { chat } = run;
  const choice = agentFor(chat.work, choices.settings, choices.found);
  if (chat.agent !== choice.agent) delete chat.session;
  chat.agent = choice.agent;
  if (choice.tookOver)
    message(
      chat,
      'system',
      t('chat.takeover', { agent: agentName(choice.agent), asked: agentName(choice.asked ?? '') }),
    );
  if (
    !choices.found.some((a) => a.id === chat.agent && a.state === 'ready') ||
    !adapterFor(chat.agent)
  )
    throw chatError(
      chat.agent === 'claude' &&
        choices.found.some((a) => a.id === 'claude' && a.state === 'missing')
        ? process.platform === 'win32'
          ? 'chat.claudeMissing'
          : 'chat.claudeMissingUnix'
        : 'chat.unavailable',
      { agent: agentName(chat.agent) },
    );
}

export function selectTakeover(run: Active): boolean {
  const agent = run.settings?.default;
  if (
    run.fallback ||
    !agent ||
    agent === run.chat.agent ||
    !adapterFor(agent) ||
    !run.found?.some((a) => a.id === agent && a.state === 'ready')
  )
    return false;
  run.fallback = true;
  message(
    run.chat,
    'system',
    t('chat.takeover', { agent: agentName(agent), asked: agentName(run.chat.agent) }),
  );
  run.chat.agent = agent;
  delete run.chat.session;
  return true;
}

/** The same per-work choice supplies every launch, including resumes and a default takeover. */
export function turnArgs(
  run: Active,
  root: string,
  adapter: ChatAdapter,
  examples?: string,
  guard?: TurnGuard,
  level?: Level,
  neverAsk?: boolean,
): string[] {
  const choice = run.settings && agentFor(run.chat.work, run.settings, run.found ?? [], adapter.id);
  prepareSelection(run, adapter.id, choice);
  if (choice?.notice) message(run.chat, 'system', choice.notice);
  return adapter.buildArgs({
    model: choice?.model,
    effort: choice?.effort,
    session: run.retryNotice ? undefined : run.chat.session,
    images: turnImages(run),
    work: run.chat.work,
    folder: run.tree,
    root,
    contained: run.contained,
    page: run.chat.page,
    change: run.chat.change,
    examples,
    guard,
    level,
    neverAsk,
  });
}
