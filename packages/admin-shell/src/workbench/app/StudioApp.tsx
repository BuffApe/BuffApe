import type { HostPartSources } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import { EmptyState, Loading } from '../../components/states.tsx';
import { captionText } from '../../components/styles.ts';
import { CodeDoor, useCodeDoor } from '../studio/frame/CodeDoor.tsx';
import type { ControlledAgent } from '../studio/frame/panelControls.ts';
import { StudioFrame } from '../studio/frame/StudioFrame.tsx';
import { PreviewChoiceContext, type SavedPreview } from '../studio/loop/PrototypeApp.tsx';
import { useAskCard } from './ask-card.ts';
import { ConversationPage, turnPanel } from './ConversationPage.tsx';
import { canReadAgents, useChat } from './chat.ts';
import { firstReadOf, withReadPointer } from './first-read.ts';
import { frameProps, useStudioPage, useStudioTitle } from './frame.ts';
import { StudioHostParts } from './host-parts.tsx';
import { hostLevelChoice, LevelChoiceContext, useLevelChoice } from './level-choice.tsx';
import { withPanelCards } from './panel-cards.ts';
import type { HostParts } from './places.ts';
import { withSources } from './sources.ts';
import { useStudio } from './useStudio.ts';

export interface StudioAppProps {
  token: string;
  parts?: HostParts;
  hostParts?: HostPartSources;
  fetch?: typeof globalThis.fetch;
  every?: number;
  dark: boolean;
  onDark: () => void;
  /** The signed-in member's stored locale, from the host's viewer, when the studio learns it. */
  onMemberLocale?: (locale: string | undefined) => void;
}

/** The container owns polling and local choices; drawn views still take props only. */
export function StudioApp(props: StudioAppProps) {
  return <StudioSession key={props.token} {...props} />;
}

function StudioSession(props: StudioAppProps) {
  const t = useT();
  const {
    state,
    levels: shown,
    gate,
    readFailed,
    unreached,
    age,
    trouble,
    detail,
    actions,
  } = useStudio(props);
  useStudioTitle(state?.product.name);
  const memberLocale = state?.viewer?.locale;
  useEffect(() => props.onMemberLocale?.(memberLocale), [memberLocale, props.onMemberLocale]);
  const door = useCodeDoor(props.fetch);
  const { page, onGo } = useStudioPage(state);
  const [panelOpen, setPanel] = useState(true);
  const [workChange, setWorkChange] = useState<string>();
  const previewChoice = useRef<SavedPreview | undefined>(undefined);
  const platformsWanted = useRef<{ ios: boolean; android: boolean } | undefined>(undefined);
  const selectionGeneration = useRef(0);
  const chooseWorkChange = (change?: string) => {
    selectionGeneration.current++;
    setWorkChange(change);
  };
  const conversation = useChat(props, gate, page, actions, workChange, selectionGeneration);
  const ask = useAskCard(conversation.chat, state ?? undefined, actions);
  const levels = useLevelChoice(
    {
      working: state && canReadAgents(state) ? state.agents.file?.level : undefined,
      committed: shown?.committed,
      effective: shown?.effective,
      neverAsk: shown?.neverAsk,
    },
    actions.level,
    props.token,
    readFailed,
  );
  if (trouble === 'local-token' && (readFailed || !state))
    return <CodeDoor {...door} minutes={5} />;
  if (trouble === 'refused' && (readFailed || !state))
    return <EmptyState title={t('workbench.trouble.refused')} />;
  if ((trouble === 'offline' || unreached) && !state)
    return <EmptyState title={t('workbench.trouble.offline')} />;
  if (typeof age === 'number')
    return <EmptyState title={t('workbench.trouble.unanswered', { count: age })} />;
  if (!state)
    return age === 'checking' ? <Loading label={t('workbench.trouble.checking')} /> : <Loading />;
  const frame = frameProps(state, {
    page,
    onGo,
    panelOpen,
    onPanel: () => setPanel((open) => !open),
    dark: props.dark,
    onDark: props.onDark,
    actions,
    t,
    chat: withReadPointer(conversation.chat, t),
    onSend: conversation.send,
  });
  if (state.work?.worktrees.length) frame.rail = { form: 'places' };
  actions.go = onGo;
  actions.answerInChat = (question, key) => {
    setPanel(true);
    conversation.answer(question, key);
  };
  actions.chooseQuestion = (question, number) => {
    void conversation.questions.choose(question, number);
  };
  actions.questionChoices = conversation.questions.choices;
  actions.firstRead = firstReadOf(conversation.chat)?.read;
  actions.questionBusy =
    conversation.questions.sending ||
    conversation.chat.state === 'running' ||
    conversation.controls.sending ||
    Object.values(conversation.questions.choices).some((q) => q.status === 'pending');
  const chatNotice = detail?.chat === conversation.chat.id ? detail?.text : undefined;
  const codingNotice = page === 'work' && workChange ? chatNotice : undefined;
  const pageNotice = detail?.chat ? codingNotice : detail?.text;
  frame.agent = turnPanel(
    frame.agent as ControlledAgent,
    conversation,
    onGo,
    t,
    conversation.trouble || trouble === 'offline'
      ? t('workbench.trouble.offline')
      : codingNotice
        ? undefined
        : chatNotice,
  );
  frame.agent = withPanelCards(
    frame.agent,
    state,
    conversation.chat.id,
    actions,
    onGo,
    platformsWanted,
    ask,
  );
  withSources(frame, conversation.sources);
  const rights = state.viewer?.rights;
  frame.onLevel =
    !state.level && (!rights || rights === 'all' || rights.includes('settings'))
      ? levels.choose
      : undefined;
  const choice = {
    ...(state.level
      ? {
          ...hostLevelChoice(levels.choice, state.level.where, state.levelCommit),
          ...(shown?.neverAsk && { neverAsk: true }),
        }
      : levels.choice),
    // The switch saves like a level: "Saving…" until the answer, and a refusal says so.
    ...(frame.onLevel ? { onNeverAsk: (on: boolean) => void levels.choose('auto', on) } : {}),
  };
  return (
    <LevelChoiceContext value={choice}>
      <StudioHostParts
        {...{ state, page }}
        parts={props.parts}
        sources={readFailed ? undefined : props.hostParts}
      >
        <StudioFrame {...frame}>
          {age === 'checking' && (
            <p role="status" style={{ ...captionText, margin: 0 }}>
              {t('workbench.trouble.checking')}
            </p>
          )}
          <PreviewChoiceContext value={previewChoice}>
            <ConversationPage
              every={props.every}
              onLevel={frame.onLevel}
              {...{
                state: page === 'work' || page === 'build' ? (gate ?? state) : state,
                page,
                actions,
                conversation,
                notice: pageNotice,
                trouble,
                agentName: frame.agent.name,
                onAnswer: () => {
                  setPanel(true);
                  conversation.focus();
                },
                onGo,
                workChange,
                setWorkChange: chooseWorkChange,
                selectionGeneration,
              }}
            />
          </PreviewChoiceContext>
        </StudioFrame>
      </StudioHostParts>
    </LevelChoiceContext>
  );
}
