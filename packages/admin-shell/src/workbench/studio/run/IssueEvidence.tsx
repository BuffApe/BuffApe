// What an issue shows as evidence: what customers wrote (each item passed to a coding agent only by the
// person, one at a time) and what failed, by release.
import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Meter } from '../../../components/Meter.tsx';
import { monoText } from '../../../components/styles.ts';
import { D, Eyebrow, Foot, List, Mono, Row, Stack, small, useWhen } from '../work/parts.tsx';
import type { Issue, Words as Written } from './types.ts';

function Pass({ passed }: { passed?: boolean }) {
  const t = useT();
  return passed ? (
    <Row>
      <Badge tone="brand" icon="check">
        {t('studio.later.iss.passed')}
      </Badge>
      <Button variant="ghost" size="sm">
        {t('studio.later.iss.takeBack')}
      </Button>
    </Row>
  ) : (
    <Button variant="secondary" size="sm" icon="send">
      {t('studio.later.iss.pass')}
    </Button>
  );
}

function Said({ w }: { w: Written }) {
  const when = useWhen();
  return (
    <li
      style={{
        display: 'grid',
        gap: 'var(--space-2)',
        paddingInlineStart: 'var(--space-3)',
        borderInlineStart: `var(--border-width-selected) solid ${w.passed ? 'var(--brand-solid)' : 'var(--border-default)'}`,
      }}
    >
      <blockquote style={{ margin: 0, color: 'var(--text-strong)' }}>
        <D>{w.text}</D>
      </blockquote>
      <Row style={{ justifyContent: 'space-between' }}>
        <span style={small}>
          <Mono>{w.from}</Mono> · {when.day(w.day)}
        </span>
        <Pass passed={w.passed} />
      </Row>
    </li>
  );
}

export function Words({ issue }: { issue: Issue }) {
  const t = useT();
  const words = issue.words ?? [];
  const passed = words.filter((w) => w.passed).length;
  return (
    <Stack gap="var(--space-3)">
      <Row style={{ justifyContent: 'space-between' }}>
        <Eyebrow>{t('studio.later.iss.wrote')}</Eyebrow>
        <Badge tone={passed ? 'brand' : 'neutral'} icon="eye">
          {t('studio.later.iss.passedOf', { passed, total: words.length })}
        </Badge>
      </Row>
      <List gap="var(--space-3)">
        {words.map((w) => (
          <Said key={w.from + w.day} w={w} />
        ))}
      </List>
      <Foot>{t('studio.later.iss.wordsFoot')}</Foot>
    </Stack>
  );
}

function Trace({ issue }: { issue: Issue }) {
  const t = useT();
  return (
    <Stack gap="var(--space-2)">
      <Eyebrow>{t('studio.later.iss.failed')}</Eyebrow>
      <pre
        translate="no"
        style={{
          ...monoText,
          margin: 0,
          padding: 'var(--space-3)',
          background: 'var(--surface-sunken)',
          borderRadius: 'var(--radius-control)',
          overflowX: 'auto',
          color: 'var(--text-strong)',
        }}
      >
        {issue.failed}
        {(issue.frames ?? []).map((f) => `\n  at ${f}`).join('')}
      </pre>
      <span style={small}>{t('studio.later.iss.scrubbed')}</span>
    </Stack>
  );
}

function ByRelease({ list }: { list: readonly (readonly [string, number])[] }) {
  const t = useT();
  const { locale } = useLocale();
  const max = Math.max(1, ...list.map((r) => r[1]));
  return (
    <Stack gap="var(--space-2)">
      <Eyebrow>{t('studio.later.iss.byRelease')}</Eyebrow>
      {list.map(([v, n]) => (
        <div
          key={v}
          style={{
            display: 'grid',
            gridTemplateColumns: '5rem minmax(0,1fr) 3rem',
            gap: 'var(--space-3)',
            alignItems: 'center',
          }}
        >
          <Mono>{v}</Mono>
          <Meter value={n} max={max} label={t('studio.later.iss.releaseCount', { v, n })} />
          <span style={{ ...small, textAlign: 'end' }}>{formatNumber(locale, n)}</span>
        </div>
      ))}
    </Stack>
  );
}

export function Failed({ issue }: { issue: Issue }) {
  return (
    <Stack gap="var(--space-4)">
      <Trace issue={issue} />
      {issue.byRelease && <ByRelease list={issue.byRelease} />}
    </Stack>
  );
}
