import type { AgentId, Chat, ChatEvent, Level } from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { agentName } from '../../agent-names.ts';
import { effectiveLevel, effectiveNeverAsk } from '../../agents-file.ts';
import { changeWorktreeGit } from '../../worktree-git-trust.ts';
import { claudePermissions } from './claude-permissions.ts';
import { codexOverrides } from './codex-overrides.ts';
import { codexSettingsChanged } from './codex-settings.ts';
import { AGENT_DEFS, type ChatImage } from './defs.ts';
import { languageRule } from './language.ts';
import { scrubLaunchIds } from './launch-ids.ts';
import { linkedPackages } from './linked.ts';
import { openCodeConfig } from './opencode-config.ts';
import { codingCommands, inTree, isPlanning } from './permissions.ts';
import { planningClaudeFolder } from './planning.ts';
import { readsSourcesFirst } from './planning-sources.ts';
import { en } from './prompt.en.ts';
import { es } from './prompt.es.ts';
import type { TurnGuard } from './turn-guard.ts';
import { type AgentOverrides, turnOverrides } from './turn-overrides.ts';
import { productVerification, verificationCommands, verifiesProduct } from './verification.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
/** The language the instructions are written in: this machine's. */
const instructionsLocale = () =>
  matchLocale(
    (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
      .replace('_', '-')
      .split('.')[0],
    messages.locales,
  );
export const t = (key: string, values?: Record<string, unknown>) =>
  messages.t(instructionsLocale(), key, values);

export interface TurnOptions extends AgentOverrides {
  session?: string;
  images?: readonly ChatImage[];
  work?: Chat['work'];
  folder?: string;
  root?: string;
  contained?: boolean;
  page?: Chat['page'];
  change?: Chat['change'];
  examples?: string;
  /** The launch's level, Never ask, limits hook and permission tool (Claude only). */
  guard?: TurnGuard;
  /** The level in effect, read once per launch: OpenCode's Autopilot approves its own asks. */
  level?: Level;
  /** Never ask (Skip permission prompts), read with the level: OpenCode approves its own asks. */
  neverAsk?: boolean;
}

export interface ChatAdapter {
  id: AgentId;
  buildArgs: (options: TurnOptions) => string[];
  parse: (line: string) => ChatEvent[];
  /** Only identified top-level assistant text may report this launch's Auto choice. */
  reply?: (line: string) => string | undefined;
  /** A plain line the studio adds to the chat, read from the CLI's own output. */
  notice?: (line: string) => string | undefined;
}

export class TranslatedChatError extends Error {
  constructor(message: string) {
    super(scrubLaunchIds(message));
  }
}
export function chatError(key: string, values?: Record<string, unknown>): Error {
  return new TranslatedChatError(t(key, values));
}
export function chatErrorMessage(error: unknown): string {
  return scrubLaunchIds(error instanceof TranslatedChatError ? error.message : t('chat.failed'));
}

/** Session ids reach Windows' shell, so only a single inert word is accepted. */
export function safeSession(session: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(session)) throw chatError('chat.session');
  return session;
}

export function buildArgs(id: AgentId, options: TurnOptions): string[] {
  const {
    session,
    images = [],
    work = 'loop',
    folder = process.cwd(),
    contained = false,
  } = options;
  const turn = AGENT_DEFS.find((def) => def.id === id)?.turn;
  if (!turn) throw chatError('chat.unavailable', { agent: agentName(id) });
  if (isPlanning(work) && (!contained || id === 'claude')) {
    if (id !== 'claude') throw chatError('chat.planningUnavailable', { agent: agentName(id) });
    const folderWithClaude = planningClaudeFolder(folder);
    if (folderWithClaude) throw chatError('chat.planningFolder', { folder: folderWithClaude });
  }
  const imageArgs =
    !images.length || !turn.images || turn.images === 'stream-json'
      ? []
      : images.flatMap(({ path }) => [turn.images as string, path]);
  const args = [...(session ? [...turn.resume, safeSession(session)] : turn.start)];
  if (id === 'opencode' && (contained || options.level === 'auto' || options.neverAsk))
    args.push('--auto');
  if (id === 'codex' && options.root && codexSettingsChanged(options.root, folder))
    throw chatError('chat.codexSettings');
  if (id === 'codex')
    args.splice(2, 0, ...codexOverrides(work, folder, options.root, options.examples));
  if (id === 'claude')
    claudePermissions(
      args,
      work,
      options.root ?? folder,
      folder,
      verificationCommands(options.root ?? folder, options),
      options.guard,
    );
  args.splice(
    id === 'codex' ? args.indexOf('--json') : args.length,
    0,
    ...turnOverrides(id, options).args,
  );
  // --json ends Codex's image value list before the session and stdin marker.
  args.splice(turn.images === '--image' ? args.indexOf('--json') : args.length, 0, ...imageArgs);
  return [...args, ...turn.stdin];
}

/** Code-owned turn settings travel with the arguments, including through a host launcher. */
export function buildEnv(id: AgentId, options: TurnOptions): NodeJS.ProcessEnv | undefined {
  if (id === 'codex' && options.root && options.folder && options.work && inTree(options.work))
    return changeWorktreeGit(options.folder, options.root);
  if (id !== 'opencode') return undefined;
  return { OPENCODE_CONFIG_CONTENT: openCodeConfig(options) };
}

export function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function jsonLine(line: string): Record<string, unknown> {
  try {
    return object(JSON.parse(line));
  } catch {
    return {};
  }
}

export function failure(message: string, authError = false): ChatEvent {
  const signedOut =
    authError ||
    /not[ _-]*(?:logged|signed)[ _-]*in|unauthenticated|unauthorized|authentication[ _-]*(?:failed|required|error)|invalid[ _-]*(?:api[ _-]*)?key|(?:login|sign[ -]?in)[ _-]*required|\b401\b/i.test(
      message,
    );
  return {
    kind: 'error',
    message: scrubLaunchIds(message),
    ...(signedOut ? { signedOut: true } : {}),
  };
}

function verificationPrompt(chat: Chat, product: string): string {
  if (!verifiesProduct(chat)) return '';
  const { commands, unavailable } = productVerification(product, chat);
  const lines: string[] = [];
  if (commands.length) lines.push(t('chat.verify', { commands: commands.join(', ') }));
  if (!commands.length && !unavailable) lines.push(t('chat.verifyAbsent'));
  if (unavailable) lines.push(t('chat.verifyUnavailable'));
  return `${lines.join('\n')}\n`;
}

/**
 * Internal instructions; only stdin receives this text and the person's words. `locale` is the
 * language the person reads the studio in: the agent answers in it.
 */
export function composePrompt(
  chat: Chat,
  product = process.cwd(),
  retryMessage?: Chat['messages'][number],
  locale?: string,
): string {
  const skills: Record<Chat['work'], string> = {
    planning: 'ape-plan-change',
    design: 'ape-design-system',
    coding: 'ape-add-feature',
    tests: 'ape-add-feature',
    validation: 'ape-critique',
    fixes: 'ape-add-feature',
    loop: 'ape-plan-change',
  };
  const context = JSON.stringify({ work: chat.work, page: chat.page, change: chat.change });
  // Legacy hosted comments also stay out. A resumed session needs only this person's latest words.
  const messages = chat.messages.filter((entry) => entry.by === undefined);
  const historyLimit = 12;
  const history = (
    retryMessage
      ? [
          ...messages.filter((entry) => entry !== retryMessage).slice(-(historyLimit - 1)),
          retryMessage,
        ]
      : chat.session
        ? messages.filter(({ from }) => from === 'you').slice(-1)
        : messages.slice(-historyLimit)
  ).map(({ from, text }) => ({
    from,
    // Private launch proofs in stored replies must not be copied to another launch/agent.
    text: scrubLaunchIds(text),
  }));
  const skill =
    chat.page === 'prototype' && chat.work === 'design' ? 'ape-prototype' : skills[chat.work];
  const current = effectiveLevel(product);
  const never = effectiveNeverAsk(product);
  // Planning on Autopilot or with Never ask has no command list: its edits stay in plan/ by the
  // studio's save.
  const listed = isPlanning(chat.work) && current !== 'auto' && !never;
  const planning = isPlanning(chat.work)
    ? `${t(listed ? 'chat.planningCommands' : 'chat.planningAutopilot')}\n${t('chat.planningQuestions')}\n`
    : '';
  const sources =
    isPlanning(chat.work) && readsSourcesFirst(product) ? `${t('chat.planningSources')}\n` : '';
  // Autopilot and Never ask have no list to pause on; the limits hold at every level.
  const pauses = current === 'auto' || never ? '' : `${t('chat.asks')}\n`;
  // With Never ask nothing waits for the person (never-ask.ts).
  const limits = never ? 'chat.limitsNeverAsk' : 'chat.limits';
  const asks = chat.agent === 'claude' && !listed ? `${pauses}${t(limits)}\n` : '';
  const packages =
    chat.agent === 'claude' || chat.agent === 'codex' ? linkedPackages(product) : undefined;
  const linked = packages
    ? `${t('chat.linkedPackages', { folder: packages.replaceAll('\\', '/') })}\n`
    : '';
  const level = t(`chat.level.${current}`);
  const verification = verificationPrompt(chat, product);
  const language = languageRule(locale, instructionsLocale());
  return `${t('chat.instructions', { skill })}
${language}${level}
${t('chat.boundaries')}
${t('chat.refused')}
${asks}${linked}${planning}${sources}${codingPrompt(chat)}${verification}Context: ${context}
Conversation: ${JSON.stringify(history)}
`;
}

function codingPrompt({ work, change, agent }: Chat): string {
  if (!change || !inTree(work)) return '';
  const commands = codingCommands(change).map((command) => `\`${command}\``);
  const allowed =
    agent === 'claude'
      ? `${t('chat.codingCommands', { commands: commands.join(', ') })}\n${t('chat.codingCheckOutput')}\n`
      : '';
  const codex = agent === 'codex' ? `${t('chat.codexGitWrite')}\n` : '';
  return `${allowed}${codex}${t('chat.addExtension')}\n`;
}
