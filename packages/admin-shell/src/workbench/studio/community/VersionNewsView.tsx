// The What's new sheet, opened from the version chip, and once more after an upgrade as "Now in
// your studio". Props in, UI out; the lines come from the package's `highlights` (contract 6).
import type { VersionLine } from '@buffcore/contracts/workbench';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import type { Tone } from '../../../components/tone.ts';

export interface VersionNewsViewProps {
  name: string;
  current: string;
  latest: string;
  /** Releases since the person's. */
  behind: number;
  /** Every line since the person's release, newest first. */
  lines: readonly VersionLine[];
  /** The features whose upgrade notes need steps (`every`: for every product), by name. */
  steps: readonly string[];
  security: boolean;
  /** After an upgrade: the same lines, as "Now in your studio". */
  now: boolean;
  onClose: () => void;
  onUpgrade?: () => void;
  onNotes?: () => void;
  onSkip?: () => void;
}

/** At most eight lines, then "and N more". */
const SHOWN = 8;
const TONES: Record<VersionLine['kind'], Tone> = {
  new: 'brand',
  better: 'info',
  fixed: 'success',
  security: 'attention',
};

/** The features' names, by config key; a key not here shows as itself. */
const FEATURES: Record<string, string> = {
  ai: 'studio.version.feature.ai',
  generation: 'studio.version.feature.generation',
  realtime: 'studio.version.feature.realtime',
  push: 'studio.version.feature.push',
  uploads: 'studio.version.feature.uploads',
  automation: 'studio.version.feature.automation',
  assistant: 'studio.version.feature.assistant',
  analytics: 'studio.version.feature.analytics',
  billing: 'studio.version.feature.billing',
  payments: 'studio.version.feature.payments',
  site: 'studio.version.feature.site',
  consent: 'studio.version.feature.consent',
  profiles: 'studio.version.feature.profiles',
  mailboxes: 'studio.version.feature.mailboxes',
  webhooks: 'studio.version.feature.webhooks',
};

function Upgrading({ steps }: { steps: readonly string[] }) {
  const t = useT();
  const { locale } = useLocale();
  const named = steps
    .filter((step) => step !== 'every')
    .map((step) => (Object.hasOwn(FEATURES, step) ? t(FEATURES[step] as string) : step));
  const features = new Intl.ListFormat(locale, { type: 'conjunction' }).format(named);
  return (
    <p style={{ ...bodyText, margin: 0 }}>
      <strong>{t('studio.version.news.upgrading')}</strong>{' '}
      {named.length > 0
        ? t('studio.version.news.steps', { features })
        : steps.length > 0
          ? t('studio.version.news.stepsEvery')
          : t('studio.version.news.nothing')}
    </p>
  );
}

function NewsSub({ name, current, latest, behind, now }: VersionNewsViewProps) {
  const t = useT();
  return (
    <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
      {now
        ? t('studio.version.news.now.sub', { name, version: latest })
        : behind > 0
          ? t('studio.version.news.behind', { current, count: behind })
          : t('studio.version.on', { current })}
    </p>
  );
}

function NewsFooter({ now, security, onClose, onSkip, onNotes, onUpgrade }: VersionNewsViewProps) {
  const t = useT();
  if (now) return <Button onClick={onClose}>{t('studio.version.news.now.done')}</Button>;
  return (
    <>
      {onSkip && (
        <Button variant="ghost" onClick={onSkip}>
          {t(security ? 'studio.version.news.week' : 'studio.version.news.skip')}
        </Button>
      )}
      {onNotes && (
        <Button variant="secondary" icon="external-link" onClick={onNotes}>
          {t('studio.version.news.notes')}
        </Button>
      )}
      <Button disabled={!onUpgrade} onClick={onUpgrade}>
        {t('studio.version.news.upgrade')}
      </Button>
    </>
  );
}

function NewsLines({ lines }: { lines: readonly VersionLine[] }) {
  const t = useT();
  const more = lines.length - SHOWN;
  return (
    <ul
      style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 'var(--space-3)' }}
    >
      {lines.slice(0, SHOWN).map((line, index) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: a list fixed per answer; two releases may carry the same words.
          key={`${index}:${line.text}`}
          style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'baseline' }}
        >
          <span style={{ flex: 'none', minInlineSize: 'calc(var(--space-6) * 3)' }}>
            <Chip size="sm" tone={TONES[line.kind]}>
              {t(`studio.version.news.kind.${line.kind}`)}
            </Chip>
          </span>
          <span style={bodyText}>{line.text}</span>
        </li>
      ))}
      {more > 0 && (
        <li style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
          {t('studio.version.news.more', { count: more })}
        </li>
      )}
    </ul>
  );
}

export function VersionNewsView(props: VersionNewsViewProps) {
  const { name, latest, security, now } = props;
  const t = useT();
  return (
    <Sheet
      title={
        now
          ? t('studio.version.news.now.title')
          : t('studio.version.news.title', { name, version: latest })
      }
      sub={<NewsSub {...props} />}
      onClose={props.onClose}
      manageFocus={false}
      footer={<NewsFooter {...props} />}
    >
      {security && !now && (
        <Banner tone="attention" icon="shield-check">
          {t('studio.version.news.security')}
        </Banner>
      )}
      <NewsLines lines={props.lines} />
      {!now && <Upgrading steps={props.steps} />}
    </Sheet>
  );
}
