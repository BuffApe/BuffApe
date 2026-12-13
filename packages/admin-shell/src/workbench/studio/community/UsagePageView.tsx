// Usage data (C8), the page under Settings as the approved draft draws it: whether sharing is on and
// why not, the acts, and the log kept on this computer (a table, or a list on a phone). Props in.
import type { UsageReply } from '@buffcore/contracts/workbench';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { usageLink, usageProps } from './UsageAskView.tsx';

type Entry = UsageReply['log'][number];

const cell: CSSProperties = {
  ...bodyText,
  padding: 'var(--space-2)',
  textAlign: 'start',
  verticalAlign: 'top',
  borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
};

export interface UsagePageProps {
  reply: UsageReply;
  phone: boolean;
  /** What the last act came to (a reset, a forget, or a forget the home didn't take). */
  notice?: string;
  onClose: () => void;
  onTurn: (on: boolean) => void;
  onReset: () => void;
  onForget: () => void;
  onExport: () => void;
}

export function UsagePageView(props: UsagePageProps) {
  const { reply, phone, notice } = props;
  const t = useT();
  const { locale } = useLocale();
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
  const sub = <p style={{ ...captionText, margin: 0 }}>{t('studio.usage.settings')}</p>;
  const log = [...reply.log].reverse();
  const key = (entry: Entry, index: number) => `${entry.at}-${entry.name}-${index}`;
  return (
    <Sheet title={t('studio.usage.page')} sub={sub} onClose={props.onClose}>
      <p style={{ ...bodyText, margin: 0 }}>
        {t(reply.sharing ? 'studio.usage.on' : 'studio.usage.offNow')}
      </p>
      {reply.off.length > 0 && (
        <p style={{ ...captionText, margin: 0 }}>
          {t('studio.usage.switches', { switches: reply.off.join(', ') })}
        </p>
      )}
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <Button size="sm" variant="secondary" onClick={() => props.onTurn(reply.answer !== 'on')}>
          {t(reply.answer === 'on' ? 'studio.usage.off' : 'studio.usage.turnOn')}
        </Button>
        <Button size="sm" variant="ghost" icon="refresh-cw" onClick={props.onReset}>
          {t('studio.usage.reset')}
        </Button>
        <Button size="sm" variant="ghost" icon="x" onClick={props.onForget}>
          {t('studio.usage.forget')}
        </Button>
        <Button size="sm" variant="ghost" icon="download" onClick={props.onExport}>
          {t('studio.usage.export')}
        </Button>
      </span>
      {notice && (
        <p role="status" style={{ ...captionText, margin: 0 }}>
          {notice}
        </p>
      )}
      {!log.length ? (
        <p style={{ ...captionText, margin: 0 }}>{t('studio.usage.empty')}</p>
      ) : phone ? (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {log.map((entry, index) => (
            <li key={key(entry, index)} style={{ ...cell, display: 'grid', gap: 'var(--space-1)' }}>
              <span style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                <span style={captionText}>{time.format(new Date(entry.at))}</span>
                <strong>{entry.name}</strong>
                <State state={entry.state} />
              </span>
              <span style={{ ...monoText, overflowWrap: 'anywhere' }}>
                {usageProps(entry.props)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <table style={{ borderCollapse: 'collapse', inlineSize: '100%' }}>
          <thead>
            <tr>
              {['time', 'event', 'props', 'state'].map((column) => (
                <th key={column} style={{ ...cell, ...captionText }}>
                  {t(`studio.usage.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {log.map((entry, index) => (
              <tr key={key(entry, index)}>
                <td style={cell}>{time.format(new Date(entry.at))}</td>
                <td style={cell}>{entry.name}</td>
                <td style={{ ...cell, ...monoText, overflowWrap: 'anywhere' }}>
                  {usageProps(entry.props)}
                </td>
                <td style={cell}>
                  <State state={entry.state} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {reply.eventsUrl && (
        <a href={reply.eventsUrl} target="_blank" rel="noopener noreferrer" style={usageLink}>
          {t('studio.usage.list')}
        </a>
      )}
    </Sheet>
  );
}

const LABEL = {
  sent: 'studio.usage.sent',
  queued: 'studio.usage.waiting',
  dropped: 'studio.usage.dropped',
};

function State({ state }: { state: Entry['state'] }) {
  const t = useT();
  return (
    <Chip size="sm" tone={state === 'sent' ? 'success' : 'neutral'}>
      {t(LABEL[state])}
    </Chip>
  );
}
