// Plan a change, from inside the full-screen prototype: the person marks what should change, says
// it in their words, and the agent turns exactly that into a change: its steps, what it touches and
// the approvals that stay theirs. Nothing is built until they say so.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import type { IconName } from '../../../components/icons.ts';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { Tabs } from '../../../components/Tabs.tsx';
import { TextArea } from '../../../components/TextArea.tsx';
import type { Level } from '../types.ts';
import { row, Seal } from './parts.tsx';
import type { FsMark, FsSample } from './types.ts';

const KIND_ICON: Record<FsMark['kind'], IconName> = {
  select: 'mouse-pointer',
  draw: 'pencil',
  area: 'layers',
};

function Mark({ m }: { m: FsMark }) {
  const t = useT();
  return (
    <li style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div style={row}>
        <span
          aria-hidden="true"
          style={{
            width: 'var(--space-6)',
            height: 'var(--space-6)',
            borderRadius: 'var(--radius-pill)',
            background: 'var(--info-solid)',
            color: 'var(--info-on-solid)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 'var(--font-size-caption)',
            fontWeight: 'var(--weight-bold)',
          }}
        >
          {m.n}
        </span>
        <Icon name={KIND_ICON[m.kind]} size="var(--icon-sm)" />
        <span style={{ ...bodyText, flex: 1, minWidth: 0 }}>{m.where}</span>
        <span style={captionText}>
          {t(`studio.loop.proto.device.${m.device === 'phone' ? 'mobile' : m.device}`)}
        </span>
        <IconButton icon="trash-2" size="sm" label={t('studio.loop.fs.removeMark', { n: m.n })} />
      </div>
      <TextArea label={t('studio.loop.fs.markNote', { n: m.n })} value={m.note} rows={2} />
    </li>
  );
}

/** The agent's draft plan: only what the person marked and said, never a canned one. */
function PlanCard({ plan, level }: { plan: FsSample['plan']; level?: Level }) {
  const t = useT();
  return (
    <Panel
      title={
        <span style={row}>
          <span translate="no" style={monoText}>
            {plan.id}
          </span>
          {t('studio.loop.fs.draftPlan')}
        </span>
      }
    >
      <h3 style={{ margin: 0, fontSize: 'var(--font-size-body)', color: 'var(--text-strong)' }}>
        {plan.title}
      </h3>
      <ol
        style={{
          ...bodyText,
          margin: 0,
          paddingInlineStart: 'var(--space-5)',
          display: 'grid',
          gap: 'var(--space-1)',
        }}
      >
        {plan.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div style={row}>
        <span style={captionText}>{t('studio.loop.fs.touches')}</span>
        {plan.touches.map((x) => (
          <Chip key={x} size="sm">
            <span translate="no">{x}</span>
          </Chip>
        ))}
      </div>
      <Seal>{t('studio.loop.fs.sealPrototype', { level: level ?? 'unknown' })}</Seal>
      <div style={row}>
        <Button size="sm">{t('studio.loop.fs.draftNow')}</Button>
        <Button size="sm" variant="secondary">
          {t('studio.loop.fs.addToPlan')}
        </Button>
      </div>
    </Panel>
  );
}

export function PlanPanel({ fs, base, level }: { fs: FsSample; base: string; level?: Level }) {
  const t = useT();
  const { plan } = fs;
  return (
    <aside
      aria-label={t('studio.loop.fs.plan')}
      style={{
        height: '100%',
        overflow: 'auto',
        boxSizing: 'border-box',
        padding: 'var(--space-4)',
        display: 'grid',
        gap: 'var(--space-3)',
        alignContent: 'start',
        background: 'var(--surface-page)',
        borderInlineStart: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <h2 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
        {t('studio.loop.fs.plan')}
      </h2>
      <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
        {t('studio.loop.fs.startsFrom', { base })}
      </p>
      <ol
        style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-3)' }}
      >
        {fs.marks.map((m) => (
          <Mark key={m.n} m={m} />
        ))}
      </ol>
      <Tabs
        label={t('studio.loop.fs.kind')}
        value="add"
        onChange={() => {}}
        tabs={[
          ['change', t('studio.loop.fs.kind.change')],
          ['add', t('studio.loop.fs.kind.add')],
          ['remove', t('studio.loop.fs.kind.remove')],
        ]}
      />
      <TextArea label={t('studio.loop.fs.words')} value={fs.text} rows={3} />
      <Button icon="sparkles">{t('studio.loop.fs.planIt')}</Button>
      <PlanCard plan={plan} level={level} />
    </aside>
  );
}
