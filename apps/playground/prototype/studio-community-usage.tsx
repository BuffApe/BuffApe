// Draft C8: the usage ask on the studio's first start, with its sample, and the Usage data page
// under Settings with the live log kept on this computer.
import { useLocale } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Chip } from '../../../packages/admin-shell/src/components/Chip.tsx';
import { Sheet } from '../../../packages/admin-shell/src/components/Sheet.tsx';
import {
  bodyText,
  captionText,
  monoText,
} from '../../../packages/admin-shell/src/components/styles.ts';
import type { UsageEvent } from './studio-community-data.ts';
import { useCommunityT } from './studio-community-words.ts';

const tap = () => {};
const props = (event: UsageEvent) => event.props;
const sampleBox: CSSProperties = {
  ...monoText,
  margin: 0,
  padding: 'var(--space-3)',
  listStyle: 'none',
  display: 'grid',
  gap: 'var(--space-1)',
  background: 'var(--surface-sunken)',
  borderRadius: 'var(--radius-control)',
  color: 'var(--text-body)',
  overflowWrap: 'anywhere',
};
const link: CSSProperties = {
  ...bodyText,
  color: 'var(--text-link)',
  fontWeight: 'var(--weight-semibold)',
};

export function UsageAsk({ events }: { events: UsageEvent[] }) {
  const t = useCommunityT();
  return (
    <Sheet
      title={t('community.usage.title')}
      onClose={tap}
      manageFocus={false}
      footer={
        <>
          <Button variant="ghost" onClick={tap}>
            {t('community.usage.later')}
          </Button>
          <Button onClick={tap}>{t('community.usage.share')}</Button>
        </>
      }
    >
      <p style={{ ...bodyText, margin: 0 }}>{t('community.usage.why')}</p>
      <ul style={sampleBox}>
        {events.slice(0, 4).map((event) => (
          <li key={event.name}>
            <strong>{event.name}</strong> {props(event)}
          </li>
        ))}
      </ul>
      <p style={{ ...bodyText, margin: 0 }}>{t('community.usage.log')}</p>
      <a href="#events" style={link}>
        {t('community.usage.list')}
      </a>
      <p style={{ ...bodyText, margin: 0 }}>{t('community.usage.thanks')}</p>
    </Sheet>
  );
}

const cell: CSSProperties = {
  ...bodyText,
  padding: 'var(--space-2)',
  textAlign: 'start',
  verticalAlign: 'top',
  borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
};

export function UsagePage({ events, phone }: { events: UsageEvent[]; phone: boolean }) {
  const t = useCommunityT();
  const { locale } = useLocale();
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: 'UTC' });
  const sub = <p style={{ ...captionText, margin: 0 }}>{t('community.usage.settings')}</p>;
  return (
    <Sheet title={t('community.usage.page')} sub={sub} onClose={tap} manageFocus={false}>
      <p style={{ ...bodyText, margin: 0 }}>{t('community.usage.on')}</p>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <Button size="sm" variant="secondary" onClick={tap}>
          {t('community.usage.off')}
        </Button>
        <Button size="sm" variant="ghost" icon="refresh-cw" onClick={tap}>
          {t('community.usage.reset')}
        </Button>
        <Button size="sm" variant="ghost" icon="x" onClick={tap}>
          {t('community.usage.forget')}
        </Button>
        <Button size="sm" variant="ghost" icon="download" onClick={tap}>
          {t('community.usage.export')}
        </Button>
      </span>
      {phone ? (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {events.map((event) => (
            <li key={event.name} style={{ ...cell, display: 'grid', gap: 'var(--space-1)' }}>
              <span style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                <span style={captionText}>{time.format(new Date(event.at ?? ''))}</span>
                <strong>{event.name}</strong>
                <State sent={event.sent} />
              </span>
              <span style={{ ...monoText, overflowWrap: 'anywhere' }}>{props(event)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <table style={{ borderCollapse: 'collapse', inlineSize: '100%' }}>
          <thead>
            <tr>
              {['time', 'event', 'props', 'state'].map((key) => (
                <th key={key} style={{ ...cell, ...captionText }}>
                  {t(`community.usage.${key}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.name}>
                <td style={cell}>{time.format(new Date(event.at ?? ''))}</td>
                <td style={cell}>{event.name}</td>
                <td style={{ ...cell, ...monoText, overflowWrap: 'anywhere' }}>{props(event)}</td>
                <td style={cell}>
                  <State sent={event.sent} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <a href="#events" style={link}>
        {t('community.usage.list')}
      </a>
    </Sheet>
  );
}

function State({ sent }: { sent?: boolean }) {
  const t = useCommunityT();
  return (
    <Chip size="sm" tone={sent ? 'success' : 'neutral'}>
      {t(sent ? 'community.usage.sent' : 'community.usage.waiting')}
    </Chip>
  );
}
