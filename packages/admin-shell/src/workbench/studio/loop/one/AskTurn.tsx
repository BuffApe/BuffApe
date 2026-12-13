// One of the agent's questions in the card's list of decisions: the question, why it matters, its
// recommendation as the primary button in its own words, and "Answer differently", which opens a
// box in the card; with no recommendation that is the primary. An answer is kept, not sent: the
// whole list goes at once from its review.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../../components/Button.tsx';
import { ReplyBox } from './ReplyBox.tsx';
import {
  CardActions,
  cardHeading,
  cardLead,
  cardMeta,
  cardStack,
  DecideBack,
  tall,
} from './TurnCard.tsx';

export interface OneQuestion {
  question: string;
  /** Why it matters, or what the answer changes, in one line. */
  context?: string;
  /** The answer the agent recommends, as short words the person can click. */
  recommend?: string;
}

export function AskTurn({
  agent,
  question,
  n,
  total,
  answer,
  reply,
  onAnswer,
  onBack,
}: {
  agent: string;
  question: OneQuestion;
  /** Where it is in the list of decisions, from 1. */
  n: number;
  total: number;
  /** The answer given before, when the person came back to change it. */
  answer?: string;
  /** The reply box open at the start, with these words (a scene or a test). */
  reply?: string;
  onAnswer?: (answer: string) => void;
  onBack?: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(reply !== undefined);
  const { recommend } = question;
  return (
    <>
      <div style={cardStack}>
        <p style={cardMeta}>
          {total > 1
            ? t('studio.one.decide.ask', { agent, n, total })
            : t('studio.one.ask.fromOne', { agent })}
        </p>
        <h2 style={cardHeading}>{question.question}</h2>
        {question.context && <p style={cardLead}>{question.context}</p>}
        {answer !== undefined && <p style={cardMeta}>{t('studio.one.decide.yours', { answer })}</p>}
      </div>
      {open ? (
        <ReplyBox
          agent={agent}
          start={reply ?? (answer !== recommend ? answer : undefined)}
          label={t('studio.one.reply.label')}
          send={t('studio.one.decide.use')}
          help={t('studio.one.decide.help', { agent })}
          onSend={
            onAnswer &&
            ((text) => {
              setOpen(false);
              onAnswer(text);
            })
          }
          onCancel={() => setOpen(false)}
        />
      ) : (
        <CardActions>
          {recommend && (
            <Button
              size="lg"
              icon="check"
              style={tall}
              disabled={!onAnswer}
              onClick={() => onAnswer?.(recommend)}
            >
              {recommend}
            </Button>
          )}
          {/* With no recommendation, answering in the person's own words is the primary. */}
          <Button
            size="lg"
            variant={recommend ? 'ghost' : 'primary'}
            style={tall}
            disabled={!onAnswer}
            onClick={() => setOpen(true)}
          >
            {t(recommend ? 'studio.one.ask.other' : 'studio.one.ask.own')}
          </Button>
          {onBack && <DecideBack onBack={onBack} />}
        </CardActions>
      )}
    </>
  );
}
