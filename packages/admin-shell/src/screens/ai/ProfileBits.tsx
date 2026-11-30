// Pieces the AI › Profiles views share: a model with its provider, a version's state, how it
// chooses, its candidates in order, and its limits in a line.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import type { Tone } from '../../components/tone.ts';
import { useFormat } from '../../hooks.ts';
import type { Candidate, ProfileLimits, ProfileState, ProfileVersion } from './profile-types.ts';

/** A model in the mono face with its provider under it: data, shown as written. */
export function ModelName({ candidate, order }: { candidate: Candidate; order?: number }) {
  return (
    <span translate="no" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <span style={{ ...monoText, color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>
        {order !== undefined && `${order}. `}
        {candidate.model}
      </span>
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
        {candidate.provider}
      </span>
    </span>
  );
}

/** Lines stacked in a cell. */
export function Stack({ children }: { children: ReactNode }) {
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', minWidth: 0 }}>
      {children}
    </span>
  );
}

/** A purpose as a page's title: the heading's size, in the mono face. */
export function TitleCode({ children }: { children: string }) {
  return (
    <span translate="no" style={{ fontFamily: 'var(--font-mono)' }}>
      {children}
    </span>
  );
}

/** A purpose or class key, in the mono face. */
export function Code({ children }: { children: string }) {
  return (
    <span translate="no" style={{ ...monoText, overflowWrap: 'anywhere' }}>
      {children}
    </span>
  );
}

const STATE_TONE: Record<ProfileState, Tone> = {
  published: 'success',
  previous: 'neutral',
  draft: 'neutral',
};

export function ProfileStateBadge({ state }: { state: ProfileState }) {
  const t = useT();
  return (
    <Badge tone={STATE_TONE[state]} {...(state === 'draft' ? { icon: 'pencil' as const } : {})}>
      {t(`admin.ai.profiles.state.${state}`)}
    </Badge>
  );
}

/** A version's candidates, one per line, numbered when the order decides. */
export function CandidateList({
  version,
}: {
  version: Pick<ProfileVersion, 'candidates' | 'choose'>;
}) {
  const listed = version.choose === 'listed' && version.candidates.length > 1;
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', minWidth: 0 }}>
      {version.candidates.map((c, i) => (
        <ModelName
          key={`${c.provider}/${c.model}`}
          candidate={c}
          {...(listed ? { order: i + 1 } : {})}
        />
      ))}
    </span>
  );
}

/** Words for the profile pieces: how it chooses, its limits, its candidates in a sentence. */
export function useProfileWords() {
  const t = useT();
  const f = useFormat();
  const seconds = (ms: number) =>
    t('admin.ai.profiles.seconds', { n: f.number(Math.round(ms / 100) / 10) });
  return {
    choose: (version: Pick<ProfileVersion, 'choose' | 'candidates'>) =>
      version.candidates.length === 1
        ? t('admin.ai.profiles.choose.one')
        : t(`admin.ai.profiles.choose.${version.choose}`),
    limits: (limits: ProfileLimits) =>
      [
        t('admin.ai.profiles.limits.out', { n: f.number(limits.maxOutputTokens) }),
        seconds(limits.timeoutMs),
        ...(limits.dailyCapMicroUsd !== undefined
          ? [t('admin.ai.profiles.limits.cap', { amount: f.microUsd(limits.dailyCapMicroUsd) })]
          : []),
      ].join(' · '),
    models: (version: Pick<ProfileVersion, 'candidates'>) =>
      f.list(version.candidates.map((c) => c.model)),
    who: (by: string | null) => by ?? t('admin.ai.profiles.byCode'),
    seconds,
  };
}
