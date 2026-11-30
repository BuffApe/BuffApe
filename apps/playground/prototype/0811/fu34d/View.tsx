import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../../../packages/admin-shell/src/components/Panel.tsx';
import {
  bodyText,
  captionText,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { SavedPlanDetail } from '../../../../../packages/admin-shell/src/workbench/studio/loop/SavedPlanDetail.tsx';
import type { Detail } from './fixtures.ts';
import type { Action, Store } from './store.ts';

const heading = {
  margin: 0,
  color: 'var(--text-strong)',
  fontSize: 'var(--font-size-body)',
  fontWeight: 'var(--weight-heading)',
} as const;

/** Props in, UI out. This isolated card reads synthetic saved sections only. */
export function DetailsView({
  store,
  saved,
  onAction,
}: {
  store: Store;
  saved: { change: Detail; journey: Detail };
  onAction: (action: Action) => void;
}) {
  const t = useT();
  return (
    <main
      style={{
        ...bodyText,
        display: 'grid',
        gap: 'var(--space-5)',
        minInlineSize: 0,
        padding: 'var(--space-4)',
      }}
    >
      <header style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <span style={captionText}>{t('fu34.drawn')}</span>
        <h1 style={{ ...heading, fontSize: 'var(--font-size-title)' }}>{t('fu34.title')}</h1>
        <p style={{ margin: 0 }}>{t('fu34.lead')}</p>
      </header>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns:
            'repeat(auto-fit, minmax(min(100%, calc(var(--space-6) * 18)), 1fr))',
          gap: 'var(--space-4)',
          alignItems: 'start',
        }}
      >
        {(['change', 'journey'] as const).map((kind) => {
          const open = kind === 'change' ? store.changeOpen : store.journeyOpen;
          return (
            <article
              key={kind}
              aria-label={t(`fu34.${kind}`)}
              style={{ minInlineSize: 0, overflowWrap: 'anywhere' }}
            >
              <Panel title={t(`fu34.${kind}`)}>
                <h2 style={heading}>
                  {kind === 'change' && <span translate="no">C-001 · </span>}
                  {t(`fu34.${kind}Title`)}
                </h2>
                <Button
                  size="lg"
                  variant="secondary"
                  aria-expanded={open}
                  aria-controls={`fu34-${kind}`}
                  style={{
                    alignSelf: 'start',
                    maxInlineSize: '100%',
                    whiteSpace: 'normal',
                    height: 'auto',
                    minBlockSize: 'var(--control-lg)',
                    paddingBlock: 'var(--space-2)',
                  }}
                  onClick={() => onAction({ type: kind })}
                >
                  {t(`fu34.${open ? 'close' : 'open'}${kind === 'change' ? 'Change' : 'Journey'}`)}
                </Button>
                {open && <CardBody kind={kind} detail={saved[kind]} />}
              </Panel>
            </article>
          );
        })}
      </div>
    </main>
  );
}

function CardBody({ kind, detail }: { kind: 'change' | 'journey'; detail: Detail }) {
  return (
    <SavedPlanDetail
      id={`fu34-${kind}`}
      kind={kind}
      file={detail.file}
      sections={Object.fromEntries(detail.sections.map((section) => [section.key, section.lines]))}
    />
  );
}
