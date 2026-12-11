// Choices made for the person (Autopilot), each in plain words with a quiet Change beside it that
// opens the reply box with that choice named; Keep them is the primary.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../../components/Button.tsx';
import { bodyText } from '../../../../components/styles.ts';
import { ReplyBox } from './ReplyBox.tsx';
import {
  CardActions,
  cardHeading,
  cardLead,
  cardList,
  cardRow,
  cardStack,
  tall,
} from './TurnCard.tsx';

export function ChoicesTurn({
  agent,
  choices,
  sending,
  onKeep,
  onReply,
}: {
  agent: string;
  choices: readonly string[];
  sending?: boolean;
  onKeep?: () => void;
  /** A message to the step's chat about one choice. */
  onReply?: (text: string) => void;
}) {
  const t = useT();
  const [changing, setChanging] = useState<string>();
  return (
    <>
      <div style={cardStack}>
        <h2 style={cardHeading}>{t('studio.one.chose.title', { agent, count: choices.length })}</h2>
        <p style={cardLead}>{t('studio.one.chose.lead')}</p>
      </div>
      <ul aria-label={t('studio.one.chose.list', { agent })} style={cardList}>
        {choices.map((choice) => (
          <li
            key={choice}
            style={{ ...cardRow, alignItems: 'center', paddingBlock: 'var(--space-1)' }}
          >
            <span style={{ ...bodyText, flex: 1, minInlineSize: 0, overflowWrap: 'anywhere' }}>
              {choice}
            </span>
            <Button
              size="sm"
              variant="ghost"
              style={tall}
              aria-label={t('studio.one.chose.changeAbout', { choice })}
              disabled={!onReply || sending}
              onClick={() => setChanging(choice)}
            >
              {t('studio.one.chose.change')}
            </Button>
          </li>
        ))}
      </ul>
      {changing !== undefined ? (
        <ReplyBox
          key={changing}
          agent={agent}
          start={t('studio.one.chose.draft', { choice: changing })}
          label={t('studio.one.reply.change')}
          send={t('studio.one.reply.sendChange')}
          onSend={
            onReply &&
            ((text) => {
              setChanging(undefined);
              onReply(text);
            })
          }
          onCancel={() => setChanging(undefined)}
        />
      ) : (
        <CardActions>
          <Button
            size="lg"
            icon="check"
            style={tall}
            disabled={!onKeep || sending}
            onClick={onKeep}
          >
            {sending ? t('studio.one.sending') : t('studio.one.chose.keep')}
          </Button>
        </CardActions>
      )}
    </>
  );
}
