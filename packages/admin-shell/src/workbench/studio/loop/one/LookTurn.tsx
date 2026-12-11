// The second look, as one card: its fixes ticked by default, all sent as one message in one turn
// with Fix. Not now leaves them all. Unticking one leaves it out of the fix.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../../components/Button.tsx';
import {
  CardActions,
  cardHeading,
  cardLead,
  cardList,
  cardRow,
  cardStack,
  tall,
} from './TurnCard.tsx';

export interface OneFinding {
  id: string;
  text: string;
}

const box = {
  inlineSize: 'var(--icon-md)',
  blockSize: 'var(--icon-md)',
  margin: 'var(--space-1) 0 0',
  flexShrink: 0,
  accentColor: 'var(--brand-solid)',
} as const;

export function LookTurn({
  agent,
  findings,
  sending,
  onFix,
  onSkip,
}: {
  agent: string;
  findings: readonly OneFinding[];
  sending?: boolean;
  /** The ticked findings to fix, and the unticked ones left. */
  onFix?: (fix: readonly OneFinding[], leave: readonly OneFinding[]) => void;
  onSkip?: (leave: readonly OneFinding[]) => void;
}) {
  const t = useT();
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const fix = findings.filter((finding) => !unticked.has(finding.id));
  const toggle = (id: string) =>
    setUnticked((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <>
      <div style={cardStack}>
        <h2 style={cardHeading}>{t('studio.one.look.title', { count: findings.length })}</h2>
        <p style={cardLead}>{t('studio.one.look.lead', { agent })}</p>
      </div>
      <ul aria-label={t('studio.one.look.list')} style={cardList}>
        {findings.map((finding) => (
          <li key={finding.id}>
            <label style={{ ...cardRow, minBlockSize: 'var(--target)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={!unticked.has(finding.id)}
                disabled={sending}
                onChange={() => toggle(finding.id)}
                style={box}
              />
              <span style={{ minInlineSize: 0, overflowWrap: 'anywhere' }}>{finding.text}</span>
            </label>
          </li>
        ))}
      </ul>
      <CardActions>
        <Button
          size="lg"
          icon="wrench"
          style={tall}
          disabled={!onFix || sending || fix.length === 0}
          onClick={() =>
            onFix?.(
              fix,
              findings.filter((finding) => unticked.has(finding.id)),
            )
          }
        >
          {sending ? t('studio.one.sending') : t('studio.one.look.fix', { count: fix.length })}
        </Button>
        <Button
          size="lg"
          variant="ghost"
          style={tall}
          disabled={!onSkip || sending}
          onClick={() => onSkip?.(findings)}
        >
          {t('studio.one.look.later')}
        </Button>
      </CardActions>
    </>
  );
}
