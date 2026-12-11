import type { Chat, NewChat, StudioState } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { useRef, useState } from 'react';
import type { ControlledAgent } from '../studio/frame/panelControls.ts';
import { useTurnDraft } from '../studio/frame/useTurnDraft.ts';
import type { StudioPage } from '../studio/types.ts';
import type { StudioActions } from './actions.ts';
import { agentName, agentT, workingAgent } from './agents.ts';
import { useChatControls } from './chat-controls.ts';
import { useChatRead, useEcho } from './chat-session.ts';
import { useChatTarget } from './chat-target.ts';
import { useQuestionChoices } from './question-choices.ts';
import type { StudioAppProps } from './StudioApp.tsx';
import { useSourceFiles } from './sources.ts';
import { codingPrerequisite } from './work.ts';

export type ChatState = StudioState & { chat?: Chat };

export function chatFor(state: StudioState, page: StudioPage, change?: string) {
  // The engine uses the page id as a chat's title. New chats keep their selection locally.
  return state.chats?.find((chat) => chat.title === page && chat.change === change);
}

/**
 * The conversation a page opens for the selected change: that change's own chat (a coding or
 * catch-up chat), else the page's one loop chat, which has no change. Without the fallback a side
 * message opened a new loop chat for each change, and the loop history was hidden.
 */
export function openChatFor(state: StudioState, page: StudioPage, change?: string) {
  const own = chatFor(state, page, change);
  if (own || !change) return own;
  // Only the loop's pages have such a chat; a page of planning, design or coding work has none.
  return WORK_OF[page] ? undefined : chatFor(state, page);
}

function chatScope(page: string, change?: string) {
  return page === 'work' || page === 'build' ? `${page}:${change ?? ''}` : page;
}

/** The kind of work each page's chat does (plan/agents.md names who does it); other pages are the loop's. */
const WORK_OF: Partial<Record<string, 'planning' | 'design' | 'coding'>> = {
  brief: 'planning',
  plan: 'planning',
  journeys: 'planning',
  structure: 'planning',
  prototype: 'design',
  brand: 'design',
  build: 'coding',
};

export function newChatFor(page: StudioPage, change?: string): NewChat {
  const work = WORK_OF[page] ?? 'loop';
  // Only a coding chat belongs to one change; a page's loop chat stays change-less (it is not a coding target).
  return { page, work, ...(change && work === 'coding' ? { change } : {}) };
}

export function panelFor(
  state: ChatState,
  page: StudioPage,
  change?: string,
  t: T = agentT,
): ControlledAgent {
  const chat = state.chat?.page === page && state.chat.change === change ? state.chat : undefined;
  const work = newChatFor(page).work;
  const chosen =
    chat?.agent ??
    chatFor(state, page, change)?.agent ??
    (work === 'loop' ? (state.agents.file?.default ?? 'claude') : workingAgent(state, work));
  const failure =
    chat?.state === 'failed'
      ? chat.messages.findLastIndex(
          (m) => m.from === 'system' && !m.tool && !m.permission && !m.end,
        )
      : -1;
  return {
    name: agentName(chosen),
    chatId: chat?.id,
    turn: {
      unready:
        canReadAgents(state) &&
        !state.agents.found.some((a) => a.id === chosen && a.state === 'ready'),
    },
    about: [t(`studio.frame.page.${page}`), change].filter(Boolean).join(' · '),
    messages: [
      ...(chat?.messages.map(({ from, text, agent, tool, permission, end, detail }, i) => ({
        from,
        text,
        ...(agent ? { agent: agentName(agent) } : {}),
        ...(tool ? { tool } : {}),
        ...(permission ? { permission } : {}),
        ...(end ? { end } : {}),
        ...(detail !== undefined ? { detail } : {}),
        ...(i === failure || (from === 'system' && detail !== undefined) ? { failure: true } : {}),
      })) ?? []),
    ],
  };
}

/** Keep the chat id independent of translated page labels. Poll only the open conversation. */
export function useChat(
  props: StudioAppProps,
  state: StudioState | null,
  page: StudioPage,
  actions: StudioActions,
  workChange?: string,
  selectionGeneration?: { current: number },
) {
  const t = useT();
  const [selected, setSelected] = useState<Record<string, string>>({});
  const fallbackGeneration = useRef(0);
  const change = page === 'work' || page === 'build' ? workChange : undefined;
  const scope = chatScope(page, change);
  const id = selected[scope] ?? (state && openChatFor(state, page, change)?.id);
  const { chat, trouble, refresh } = useChatRead(props, id);
  const send: StudioActions['send'] = async (id, text, _wait, attachments, fresh, quiet) => {
    // Only a message of marks carries pictures, a fix says it is one, and the step's card words its
    // own refusals; every other send keeps its three arguments.
    const result = await (quiet
      ? actions.send(id, text, false, attachments, fresh, true)
      : fresh
        ? actions.send(id, text, false, attachments, true)
        : attachments
          ? actions.send(id, text, false, attachments)
          : actions.send(id, text, false));
    void refresh();
    return result;
  };
  const sendTo = useChatTarget(
    state,
    { ...actions, send },
    (page, id, change) => setSelected((ids) => ({ ...ids, [chatScope(page, change)]: id })),
    selectionGeneration ?? fallbackGeneration,
  );
  const newChat = async () => {
    const next = await actions.newChat(newChatFor(page, change));
    if (next) {
      setSelected((ids) => ({ ...ids, [scope]: next.id }));
    }
    return next;
  };
  const open = chat?.page === page ? chat : undefined;
  const active = open ?? emptyChat(state, page, id, change);
  const prerequisite =
    active.work === 'coding' ? codingPrerequisite(state, active.change) : undefined;
  const blockingReason =
    prerequisite && prerequisite.status !== 'ready'
      ? t(`studio.work.reason.${prerequisite.status}`)
      : undefined;
  const blocked = isUnready(state, active.agent) || !!blockingReason;
  const sources = useSourceFiles(actions, t);
  const planning = active.work === 'planning' || active.work === 'loop';
  const echo = useEcho(active, async (text, waitForRefresh, attachments) => {
    if (blockingReason) return false;
    if (active.work === 'coding')
      return sendTo({ page, work: 'coding', change: active.change }, text);
    const target = id ?? (await newChat())?.id;
    if (!target) return false;
    // Dropped or picked files go to plan/sources/ first; a refusal keeps the words and the chips.
    // Only a send with files waits for them: every other send starts as before.
    // A message already holding 8 pictures leaves its files waiting for the next one.
    const room = (attachments?.length ?? 0) < 8;
    const brought =
      planning && room && sources.chips.length ? await sources.bring(target) : undefined;
    if (brought === false) return false;
    if (brought) attachments = [...(attachments ?? []), brought];
    if (attachments) return !!(await send(target, text, waitForRefresh, attachments));
    return !!(await (waitForRefresh === false ? send(target, text, false) : send(target, text)));
  });
  const rights = state?.viewer?.rights;
  const turn = useChatControls(
    echo.chat,
    actions,
    refresh,
    !!state && (!rights || rights === 'all' || rights.includes('build')),
  );
  const questions = useQuestionChoices(active, (text) => echo.send(text, false), echo.clear);
  const draft = useTurnDraft(
    id || `page:${scope}`,
    blocked ? 'failed' : echo.chat.state,
    (text, attachments) =>
      attachments ? echo.send(text, undefined, attachments) : echo.send(text),
    {
      owner: props.fetch ?? globalThis.fetch,
      fallback: `page:${scope}`,
      ...turnOutcome(echo.chat),
    },
  );
  return {
    chat: turn.cleared ? { ...echo.chat, state: 'idle' as const } : echo.chat,
    /** The open chat was read (or there is none, or it cannot be read): its questions are known. */
    read: !id || !!open || trouble,
    trouble,
    send: draft.send,
    sendTo,
    questions,
    newChat,
    answer: draft.answer,
    focus: draft.focus,
    retry: () => retryLast(echo.chat, echo.send),
    skip: echo.send,
    controls: { ...turn, sending: echo.sending, composer: draft.composer, blockingReason },
    sources: planning && actions.sources ? sources : undefined,
  };
}

function emptyChat(
  state: StudioState | null,
  page: StudioPage,
  id?: string | null,
  change?: string,
): Chat {
  const body = newChatFor(page, change);
  return {
    ...body,
    id: id ?? '',
    title: page,
    agent:
      state && body.work !== 'loop'
        ? workingAgent(state, body.work)
        : (state?.agents.file?.default ?? 'claude'),
    state: state?.chats?.find((chat) => chat.id === id)?.state ?? 'idle',
    messages: [],
  };
}

export function canReadAgents(state: StudioState) {
  const rights = state.viewer?.rights;
  return !rights || rights === 'all' || rights.includes('read:agents');
}

function turnOutcome(chat: Chat) {
  const start = chat.messages.findLastIndex(
    (message) => message.from === 'you' && !message.comment,
  );
  const end = chat.messages.slice(start + 1).findLast((message) => message.end)?.end;
  const unsent = chat.messages.slice(start + 1).some((message) => message.unsent);
  return {
    turn: chat.messages[start]?.at,
    succeeded: chat.state === 'idle' && !!end && !end.failed,
    ...(unsent && start >= 0 ? { unsent: chat.messages[start]?.text } : {}),
  };
}

function isUnready(state: StudioState | null, agent: Chat['agent']) {
  return (
    !!state &&
    canReadAgents(state) &&
    !state.agents.found.some((a) => a.id === agent && a.state === 'ready')
  );
}

function retryLast(chat: Chat, send: (text: string) => Promise<boolean>) {
  const text = chat.messages.findLast((m) => m.from === 'you' && !m.comment)?.text;
  if (text) return send(text);
}
