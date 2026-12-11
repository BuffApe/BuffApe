// A planning step's one "Your turn" card, then what is done folded under it. The card asks one
// thing at a time: the agent's questions, the second look, the choices made for the person, then
// the step itself. While the agent works the card says so, and what is pressed meanwhile waits.
import type { ReviewStep } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../../components/Banner.tsx';
import type { StepDraft } from '../SaveStep.tsx';
import { AskTurn, type OneQuestion } from './AskTurn.tsx';
import { ChoicesTurn } from './ChoicesTurn.tsx';
import { DoneLines, type OneDone } from './DoneLines.tsx';
import { LookTurn, type OneFinding } from './LookTurn.tsx';
import { ReplyBox } from './ReplyBox.tsx';
import { StepTurn } from './StepTurn.tsx';
import { TurnCard } from './TurnCard.tsx';
import { NextLines, type OneQueued, type OneWorking, WorkingBlock } from './Working.tsx';

export type { OneDone, OneFinding, OneQuestion, OneQueued, OneWorking };

/** The one thing the card asks now. */
export type OneItem =
  | { kind: 'ask'; key: string; questions: readonly OneQuestion[]; at: number }
  | { kind: 'look'; key: string; findings: readonly OneFinding[] }
  | { kind: 'choices'; key: string; items: readonly string[] }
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
  onAnswer?: (answer: string) => void;
  onFix?: (fix: readonly OneFinding[], leave: readonly OneFinding[]) => void;
  onSkip?: (leave: readonly OneFinding[]) => void;
  onKeep?: () => void;
  onReply?: (text: string) => void;
  onCancel?: (id: string) => void;
  onAgain?: () => void;
  onRetry?: (key: string) => void;
  /** A reply that did not go after its tries: back in the box to send again. */
  back?: string;
  onBack?: () => void;
}

function Item(props: OneCardProps & { item: OneItem }) {
  const { item, agent, sending } = props;
  switch (item.kind) {
    case 'ask':
      return (
        <AskTurn
          key={`${item.key}:${item.at}`}
          agent={agent}
          questions={item.questions}
          at={item.at}
          sending={sending}
          onAnswer={props.onAnswer}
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
    case 'choices':
      return (
        <ChoicesTurn
          key={item.key}
          agent={agent}
          choices={item.items}
          sending={sending}
          onKeep={props.onKeep}
          onReply={props.onReply}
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
  return (
    <>
      {(working || shown || props.back !== undefined) && (
        <TurnCard n={props.n} total={props.total} busy={working ? props.agent : undefined}>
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
              onSend={props.onReply}
              onCancel={props.onBack}
            />
          ) : (
            shown && <Item {...props} item={shown} />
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
