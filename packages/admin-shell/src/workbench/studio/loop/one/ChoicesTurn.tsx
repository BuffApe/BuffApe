// One choice made for the person (Autopilot) in the card's list of decisions: what was chosen, then
// why it matters and what changing it would mean, in the agent's plain words (or, without them,
// what Keep and Change do), with Keep as the primary and a quiet Change that opens a box in the
// card. The answer is kept, not sent: the whole list goes at once from its review.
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

/** A decision's answer: the person's words, or Keep for a choice made for them. */
export interface OneAnswer {
  text: string;
  keep?: true;
}

export function ChoicesTurn({
  agent,
  choice,
  context,
  n,
  total,
  answer,
  onAnswer,
  onBack,
}: {
  agent: string;
  /** What the agent chose, in its own words. */
  choice: string;
  /** Why it matters to the person and what changing it would mean, in one line. */
  context?: string;
  n: number;
  total: number;
  /** The answer given before, when the person came back to change it. */
  answer?: OneAnswer;
  onAnswer?: (answer: OneAnswer) => void;
  onBack?: () => void;
}) {
  const t = useT();
  const [changing, setChanging] = useState(false);
  return (
    <>
      <div style={cardStack}>
        <p style={cardMeta}>
          {total > 1
            ? t('studio.one.decide.chose', { agent, n, total })
            : t('studio.one.decide.choseOne', { agent })}
        </p>
        <h2 style={cardHeading}>{choice}</h2>
        <p style={cardLead}>{context ?? t('studio.one.decide.choseLead', { agent })}</p>
        {answer && (
          <p style={cardMeta}>
            {t('studio.one.decide.yours', {
              answer: answer.keep ? t('studio.one.decide.kept') : answer.text,
            })}
          </p>
        )}
      </div>
      {changing ? (
        <ReplyBox
          agent={agent}
          start={answer && !answer.keep ? answer.text : undefined}
          label={t('studio.one.reply.change')}
          send={t('studio.one.decide.use')}
          help={t('studio.one.decide.help', { agent })}
          onSend={
            onAnswer &&
            ((text) => {
              setChanging(false);
              onAnswer({ text });
            })
          }
          onCancel={() => setChanging(false)}
        />
      ) : (
        <CardActions>
          <Button
            size="lg"
            icon="check"
            style={tall}
            disabled={!onAnswer}
            onClick={() => onAnswer?.({ text: choice, keep: true })}
          >
            {t('studio.one.decide.keep')}
          </Button>
          <Button
            size="lg"
            variant="ghost"
            style={tall}
            disabled={!onAnswer}
            onClick={() => setChanging(true)}
          >
            {t('studio.one.chose.change')}
          </Button>
          {onBack && <DecideBack onBack={onBack} />}
        </CardActions>
      )}
    </>
  );
}
