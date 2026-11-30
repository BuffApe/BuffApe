import { useLocale, useT } from '@buffcore/i18n/react';
import { type ReactNode, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { KV } from '../../../components/KV.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { Seal } from './parts.tsx';
import type { BriefDoc } from './types.ts';

const h = {
  margin: 0,
  fontSize: 'var(--font-size-body)',
  fontWeight: 'var(--weight-heading)',
  color: 'var(--text-strong)',
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-2)',
} as const;

const list = {
  margin: 0,
  padding: 0,
  listStyle: 'none',
  display: 'grid',
  gap: 'var(--space-2)',
} as const;

/**
 * The brief, short first: what it is, who uses it, the kind and the first must-have, then each
 * section folded under its heading with a one-line preview. The product's words stay as written.
 */
export function BriefDocument({ brief }: { brief: BriefDoc }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <Summary brief={brief} all={all} onAll={() => setAll((open) => !open)} />
      <Panel>
        <Sections brief={brief} all={all} />
      </Panel>
    </>
  );
}

/** What it is, who uses it, the kind and the first must-have; the whole brief a click away. */
function Summary({ brief, all, onAll }: { brief: BriefDoc; all: boolean; onAll: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const who = new Intl.ListFormat(locale, { type: 'conjunction' }).format(
    brief.who.map((w) => w.role),
  );
  const [first, ...rest] = brief.must ?? [];
  return (
    <Panel>
      <section style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <h2 style={h}>{t('studio.loop.brief.what')}</h2>
        <p style={{ ...bodyText, margin: 0 }}>{brief.what}</p>
      </section>
      <KV
        cols={1}
        items={[
          [t('studio.loop.brief.who'), who],
          [
            t('studio.loop.brief.kind'),
            brief.kind ? (
              <Chip key="kind" size="sm">
                {brief.kind}
              </Chip>
            ) : (
              ''
            ),
          ],
          [
            t('studio.loop.brief.must'),
            first ? t('studio.loop.brief.firstMust', { first, count: rest.length }) : '',
          ],
        ]}
      />
      <div>
        <Button size="sm" variant="ghost" aria-expanded={all} onClick={onAll}>
          {t(all ? 'studio.loop.brief.foldAll' : 'studio.loop.brief.readAll')}
        </Button>
      </div>
    </Panel>
  );
}

/** One section of the brief, folded: its heading and a line of what it says. */
function Fold({
  title,
  preview,
  open,
  children,
}: {
  title: ReactNode;
  preview: string;
  open: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open}>
      <summary
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-3)',
          minBlockSize: 'var(--control-sm)',
          cursor: 'pointer',
        }}
      >
        <h2 style={{ ...h, flexShrink: 0 }}>{title}</h2>
        <span
          style={{
            ...captionText,
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontWeight: 'var(--weight-regular)',
          }}
        >
          {preview}
        </span>
        <Icon name="chevron-down" size="var(--icon-sm)" />
      </summary>
      <div style={{ display: 'grid', gap: 'var(--space-2)', paddingBlock: 'var(--space-2)' }}>
        {children}
      </div>
    </details>
  );
}

function Sections({ brief, all }: { brief: BriefDoc; all: boolean }) {
  const t = useT();
  const kind = brief.kind ? t(`studio.loop.brief.kind.${brief.kind}`) : '';
  // Each key carries `all`: the button opens or folds every section at once; each still opens alone.
  const fold = { open: all };
  return (
    <>
      <Fold
        {...fold}
        key={`who:${all}`}
        title={t('studio.loop.brief.who')}
        preview={brief.who.map((w) => w.role).join(' · ')}
      >
        <KV
          cols={1}
          items={brief.who.map((w) => [
            w.role,
            `${w.where ? `${t(`studio.loop.where.${w.where}`)}. ` : ''}${w.note ?? ''}`,
          ])}
        />
      </Fold>
      <Fold
        {...fold}
        key={`kind:${all}`}
        title={
          <>
            {t('studio.loop.brief.kind')} {brief.kind && <Chip size="sm">{brief.kind}</Chip>}
          </>
        }
        preview={kind}
      >
        <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>{kind}</p>
      </Fold>
      <Fold
        {...fold}
        key={`earns:${all}`}
        title={
          <>
            {t('studio.loop.brief.earns')} <Seal>{t('studio.loop.money')}</Seal>
          </>
        }
        preview={brief.earns ?? ''}
      >
        <p style={{ ...bodyText, margin: 0 }}>{brief.earns}</p>
      </Fold>
      <Fold
        {...fold}
        key={`must:${all}`}
        title={t('studio.loop.brief.must')}
        preview={brief.must?.join(' · ') ?? ''}
      >
        <ul style={list}>
          {brief.must?.map((m) => (
            <li key={m} style={{ ...bodyText, display: 'flex', gap: 'var(--space-2)' }}>
              <Icon name="check" size="var(--icon-md)" />
              {m}
            </li>
          ))}
        </ul>
      </Fold>
      <Fold
        {...fold}
        key={`later:${all}`}
        title={t('studio.loop.brief.later')}
        preview={brief.later?.join(' · ') ?? ''}
      >
        <ul style={list}>
          {brief.later?.map((m) => (
            <li key={m} style={{ ...bodyText, color: 'var(--text-muted)' }}>
              {m}
            </li>
          ))}
        </ul>
      </Fold>
    </>
  );
}
