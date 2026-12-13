// The usage ask (C8), as the approved draft draws it: why, the package's sample, where the log is,
// the list of events, and the two answers. Props in, UI out.
import type { UsageReply } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { bodyText, monoText } from '../../../components/styles.ts';

export const usageProps = (props: Record<string, unknown>) =>
  Object.entries(props)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ');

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
export const usageLink: CSSProperties = {
  ...bodyText,
  color: 'var(--text-link)',
  fontWeight: 'var(--weight-semibold)',
};

export function UsageAskView({
  sample,
  eventsUrl,
  onShare,
  onLater,
}: {
  sample: UsageReply['sample'];
  eventsUrl: string | null;
  onShare: () => void;
  onLater: () => void;
}) {
  const t = useT();
  return (
    <Sheet
      title={t('studio.usage.title')}
      onClose={onLater}
      footer={
        <>
          <Button variant="ghost" onClick={onLater}>
            {t('studio.usage.later')}
          </Button>
          <Button onClick={onShare}>{t('studio.usage.share')}</Button>
        </>
      }
    >
      <p style={{ ...bodyText, margin: 0 }}>{t('studio.usage.why')}</p>
      <ul style={sampleBox}>
        {sample.slice(0, 4).map((event) => (
          <li key={event.name}>
            <strong>{event.name}</strong> {usageProps(event.props)}
          </li>
        ))}
      </ul>
      <p style={{ ...bodyText, margin: 0 }}>{t('studio.usage.log')}</p>
      {eventsUrl && (
        <a href={eventsUrl} target="_blank" rel="noopener noreferrer" style={usageLink}>
          {t('studio.usage.list')}
        </a>
      )}
      <p style={{ ...bodyText, margin: 0 }}>{t('studio.usage.thanks')}</p>
    </Sheet>
  );
}
