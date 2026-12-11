// The agent's question, one per card: its recommendation is the primary button, in its own words;
// "Answer differently" opens a reply box in the card; with no recommendation it is the primary.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../../components/Button.tsx';
import { ReplyBox } from './ReplyBox.tsx';
import { CardActions, cardHeading, cardMeta, cardStack, tall } from './TurnCard.tsx';

export interface OneQuestion {
  question: string;
  /** The answer the agent recommends, as short words the person can click. */
  recommend?: string;
}

export function AskTurn({
  agent,
  questions,
  at,
  sending,
  reply,
  onAnswer,
}: {
  agent: string;
  questions: readonly OneQuestion[];
  /** The question shown, from 0. */
  at: number;
  sending?: boolean;
  /** The reply box open at the start, with these words (a scene or a test). */
  reply?: string;
  onAnswer?: (answer: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(reply !== undefined);
  const question = questions[at];
  if (!question) return null;
  const total = questions.length;
  return (
    <>
      <div style={cardStack}>
        <p style={cardMeta}>
          {total > 1
            ? t('studio.one.ask.from', { agent, n: at + 1, total })
            : t('studio.one.ask.fromOne', { agent })}
        </p>
        <h2 style={cardHeading}>{question.question}</h2>
      </div>
      {open ? (
        <ReplyBox
          agent={agent}
          start={reply}
          label={t('studio.one.reply.label')}
          send={t('studio.one.reply.send')}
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
          {question.recommend && (
            <Button
              size="lg"
              icon="check"
              style={tall}
              disabled={!onAnswer || sending}
              onClick={() => question.recommend && onAnswer?.(question.recommend)}
            >
              {sending ? t('studio.one.sending') : question.recommend}
            </Button>
          )}
          {/* With no recommendation, answering in the person's own words is the primary. */}
          <Button
            size="lg"
            variant={question.recommend ? 'ghost' : 'primary'}
            style={tall}
            disabled={!onAnswer || sending}
            onClick={() => setOpen(true)}
          >
            {sending && !question.recommend ? t('studio.one.sending') : t('studio.one.ask.other')}
          </Button>
        </CardActions>
      )}
    </>
  );
}
