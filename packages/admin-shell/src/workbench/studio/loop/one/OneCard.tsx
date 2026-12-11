// A planning step's one "Your turn" card, then what is done folded under it. The card asks one
// thing at a time: the step's decisions (the agent's questions and the choices made for the person,
// answered in turn and sent as one batch), the second look, then the step itself. While the agent
// works the card says so, and what is pressed meanwhile waits.
import type { ReviewStep } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Banner } from '../../../../components/Banner.tsx';
import type { StepDraft } from '../SaveStep.tsx';
import type { OneQuestion } from './AskTurn.tsx';
import type { OneAnswer } from './ChoicesTurn.tsx';
import { DecideTurn, type OneDecision } from './DecideTurn.tsx';
import { DoneLines, type OneDone } from './DoneLines.tsx';
import { LookTurn, type OneFinding } from './LookTurn.tsx';
import { ReplyBox } from './ReplyBox.tsx';
import { StepTurn } from './StepTurn.tsx';
import { TurnCard } from './TurnCard.tsx';
import { NextLines, type OneQueued, type OneWorking, WorkingBlock } from './Working.tsx';

export type { OneAnswer, OneDecision, OneDone, OneFinding, OneQuestion, OneQueued, OneWorking };

/** The one thing the card asks now. */
export type OneItem =
  | {
      kind: 'decide';
      key: string;
      items: readonly OneDecision[];
      /** The answers given so far, by decision. */
      answers: Readonly<Record<string, OneAnswer>>;
    }
  | { kind: 'look'; key: string; findings: readonly OneFinding[] }
  | { kind: 'step' };

export interface OneCardProps {
  step: ReviewStep;
  agent: string;
  /** Nothing to ask (and nobody working) draws no card. */
  item?: OneItem;
  /** What is left on the step: this one (`n`) of the open ones; one alone draws no count. */
  n: number;
  total: number;
  working?: OneWorking;
  next?: readonly OneQueued[];
  /** The card's own press is on its way. */
  sending?: boolean;
  error?: string;
  done?: readonly OneDone[];
  reviewing?: boolean;
  /** The step's save and why its Next waits. */
  draft?: StepDraft;
  why?: string;
  onNext?: (label: string) => void;
  /** Keeps one decision's answer; nothing goes until `onSendAnswers`. */
  onAnswer?: (id: string, answer: OneAnswer) => void;
  /** Sends every answer as one message, and keeps the kept choices, in one press. */
  onSendAnswers?: () => unknown;
  onFix?: (fix: readonly OneFinding[], leave: readonly OneFinding[]) => void;
  onSkip?: (leave: readonly OneFinding[]) => void;
  onReply?: (text: string) => void;
  onCancel?: (id: string) => void;
  onAgain?: () => void;
  onRetry?: (key: string) => void;
  /** A reply that did not go after its tries: back in the box to send again. */
  back?: string;
  /** Why the words are back, when it was not a failed send (the agent asked again). */
  backNote?: string;
  onBack?: () => void;
}

function Item(props: OneCardProps & { item: OneItem; onCounted: (counted: boolean) => void }) {
  const { item, agent, sending } = props;
  switch (item.kind) {
    case 'decide':
      return (
        <DecideTurn
          key={item.key}
          agent={agent}
          items={item.items}
          answers={item.answers}
          sending={sending}
          onAnswer={props.onAnswer}
          onSend={props.onSendAnswers}
          onCounted={props.onCounted}
        />
      );
    case 'look':
      return (
        <LookTurn
          key={item.key}
          agent={agent}
          findings={item.findings}
          sending={sending}
          onFix={props.onFix}
          onSkip={props.onSkip}
        />
      );
    default:
      return (
        <StepTurn
          step={props.step}
          agent={agent}
          draft={props.draft}
          why={props.why}
          sending={sending}
          onNext={props.onNext}
          onReply={props.onReply}
        />
      );
  }
}

export function OneCard(props: OneCardProps) {
  const t = useT();
  const { working, item, next = [] } = props;
  // While the agent works on the step, the step itself waits: there is nothing to read yet.
  const shown = working && item?.kind === 'step' ? undefined : item;
  const backBox = props.back !== undefined && !!props.onBack;
  // One counter at a time: a decision's own "n of total" stands in for the step's parts.
  const [counted, setCounted] = useState(false);
  const inner = counted && shown?.kind === 'decide' && !backBox;
  return (
    <>
      {(working || shown || props.back !== undefined) && (
        <TurnCard
          n={props.n}
          total={inner ? 0 : props.total}
          busy={working ? props.agent : undefined}
        >
          {working && <WorkingBlock agent={props.agent} working={working} />}
          {next.length > 0 && <NextLines next={next} onCancel={props.onCancel} />}
          {working && shown && (
            <hr
              style={{
                margin: 0,
                border: 0,
                borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
              }}
            />
          )}
          {props.back !== undefined && props.onBack ? (
            <ReplyBox
              agent={props.agent}
              start={props.back}
              resend
              label={t('studio.one.reply.change')}
              send={t('studio.one.reply.sendChange')}
              help={props.backNote}
              onSend={props.onReply}
              onCancel={props.onBack}
            />
          ) : (
            shown && <Item {...props} item={shown} onCounted={setCounted} />
          )}
          {props.error && <Banner tone="error">{props.error}</Banner>}
        </TurnCard>
      )}
      <DoneLines
        lines={props.done ?? []}
        agent={props.agent}
        reviewing={props.reviewing}
        onAgain={props.onAgain}
        onRetry={props.onRetry}
      />
    </>
  );
}
