// The review of a step's decisions, once every one has an answer: each with its answer and a quiet
// Change, then one primary "Send N answers" that sends them all as one message, one agent turn.
import { useT } from '@buffcore/i18n/react';
import { useRef } from 'react';
import { Button } from '../../../../components/Button.tsx';
import { bodyText, captionText } from '../../../../components/styles.ts';
import type { OneAnswer } from './ChoicesTurn.tsx';
import type { OneDecision } from './DecideTurn.tsx';
import {
  CardActions,
  cardHeading,
  cardLead,
  cardList,
  cardRow,
  cardStack,
  DecideBack,
  tall,
} from './TurnCard.tsx';

const words = (item: OneDecision) => (item.kind === 'question' ? item.question : item.choice);

export function ReviewTurn({
  agent,
  items,
  answers,
  sending,
  onChange,
  onSend,
  onBack,
}: {
  agent: string;
  items: readonly OneDecision[];
  answers: Readonly<Record<string, OneAnswer>>;
  sending?: boolean;
  /** Back to one decision, by its place in the list. */
  onChange: (at: number) => void;
  onSend?: () => unknown;
  onBack: () => void;
}) {
  const t = useT();
  // One press sends: a second one before the card redraws does nothing.
  const pressed = useRef(false);
  const send = () => {
    if (pressed.current || sending || !onSend) return;
    pressed.current = true;
    return onSend();
  };
  if (!sending) pressed.current = false;
  return (
    <>
      <div style={cardStack}>
        <h2 style={cardHeading}>{t('studio.one.decide.review')}</h2>
        <p style={cardLead}>{t('studio.one.decide.reviewLead', { agent })}</p>
      </div>
      <ul aria-label={t('studio.one.decide.list')} style={cardList}>
        {items.map((item, at) => {
          const answer = answers[item.id];
          return (
            <li key={item.id} style={{ ...cardRow, alignItems: 'center' }}>
              <span style={{ display: 'grid', gap: 'var(--space-1)', flex: 1, minInlineSize: 0 }}>
                <span style={{ ...bodyText, overflowWrap: 'anywhere' }}>{words(item)}</span>
                <span style={{ ...captionText, overflowWrap: 'anywhere' }}>
                  {answer?.keep ? t('studio.one.decide.kept') : answer?.text}
                </span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                style={tall}
                aria-label={t('studio.one.decide.changeAbout', { item: words(item) })}
                disabled={sending}
                onClick={() => onChange(at)}
              >
                {t('studio.one.chose.change')}
              </Button>
            </li>
          );
        })}
      </ul>
      <CardActions>
        <Button size="lg" icon="send" style={tall} disabled={!onSend || sending} onClick={send}>
          {sending ? t('studio.one.sending') : t('studio.one.decide.send', { count: items.length })}
        </Button>
        {!sending && <DecideBack onBack={onBack} />}
      </CardActions>
    </>
  );
}
