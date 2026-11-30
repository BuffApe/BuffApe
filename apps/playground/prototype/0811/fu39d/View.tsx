import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../../../packages/admin-shell/src/components/Panel.tsx';
import {
  bodyText,
  captionText,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { TextArea } from '../../../../../packages/admin-shell/src/components/TextArea.tsx';
import { type Action, prerequisite, type Store, selectedChange } from './store.ts';

export const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const row = { display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' } as const;
export const buttonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;
export type Props = { store: Store; onAction: (action: Action) => void };

/** Proposed Work view. All navigation and coding callbacks act on sample data only. */
export function WorkView({ store, onAction }: Props) {
  const t = useT();
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu39.drawn')}</span>
        <h1 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
          {t(store.page === 'work' ? 'fu39.title' : 'fu39.prototype')}
        </h1>
        <p style={{ margin: 0 }}>
          {t(store.page === 'work' ? 'fu39.intro' : 'fu39.prototypeCopy')}
        </p>
      </header>
      {store.page === 'work' ? (
        <>
          <Panel title={t('fu39.changes')}>
            <div style={row}>
              {store.changes.map((c) => (
                <Button
                  key={c.id}
                  size="lg"
                  style={buttonStyle}
                  variant="secondary"
                  aria-pressed={store.selected === c.id}
                  onClick={() => onAction({ type: 'select', id: c.id })}
                >
                  <span>
                    <span translate="no">{c.id}</span>
                    {' · '}
                    {t(`fu39.change.${c.title}`)}
                  </span>
                </Button>
              ))}
              {store.selected && (
                <Button
                  size="lg"
                  variant="secondary"
                  style={buttonStyle}
                  onClick={() => onAction({ type: 'select', id: null })}
                >
                  {t('fu39.clear')}
                </Button>
              )}
            </div>
          </Panel>
          <Panel title={t('fu39.selected')}>
            <Selection store={store} onAction={onAction} />
          </Panel>
          {!store.composer && (
            <Button size="lg" style={buttonStyle} onClick={() => onAction({ type: 'compose' })}>
              {t('fu39.compose')}
            </Button>
          )}
          {store.composer && <Composer store={store} onAction={onAction} />}
        </>
      ) : (
        <Panel title={t('fu39.selected')}>
          <Selection store={store} onAction={onAction} />
          <Button
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() => onAction({ type: 'back' })}
          >
            {t('fu39.back')}
          </Button>
        </Panel>
      )}
    </main>
  );
}

function Selection({ store, onAction }: Props) {
  const t = useT();
  const { locale } = useLocale();
  const c = selectedChange(store);
  const p = c?.prototype;
  const status = prerequisite(store);
  return (
    <section style={stack} data-selected-change={c?.id ?? ''}>
      {c && (
        <strong>
          <span translate="no">{c.id}</span>
          {' · '}
          {t(`fu39.change.${c.title}`)}
        </strong>
      )}
      {p && p !== 'unknown' && (
        <span>
          {t('fu39.version', { version: new Intl.NumberFormat(locale).format(p.version) })}
        </span>
      )}
      <strong role="status" data-prerequisite={status}>
        {t(`fu39.status.${status}`)}
      </strong>
      <p id="work-prerequisite" style={{ margin: 0 }}>
        {t(`fu39.reason.${status}`)}
      </p>
      {c && status !== 'ready' && store.page === 'work' && (
        <Button
          size="lg"
          variant="secondary"
          style={buttonStyle}
          onClick={() => onAction({ type: 'prototype' })}
        >
          {t('fu39.open')}
        </Button>
      )}
    </section>
  );
}

function Composer({ store, onAction }: Props) {
  const t = useT();
  const { locale } = useLocale();
  const c = selectedChange(store);
  const p = c?.prototype;
  const ready = prerequisite(store) === 'ready';
  return (
    <Panel title={t('fu39.composer')}>
      <section style={stack} data-composer-change={c?.id ?? ''}>
        {c && (
          <strong>
            <span translate="no">{c.id}</span>
            {' · '}
            {t(`fu39.change.${c.title}`)}
          </strong>
        )}
        {!ready && <p style={{ margin: 0 }}>{t(`fu39.reason.${prerequisite(store)}`)}</p>}
        {ready && (
          <TextArea
            label={t('fu39.message')}
            value={store.draft}
            onChange={(text) => onAction({ type: 'draft', text })}
          />
        )}
        <Button
          size="lg"
          style={buttonStyle}
          disabled={!ready || !store.draft.trim()}
          aria-describedby="work-prerequisite"
          onClick={() => {
            if (c && p && p !== 'unknown')
              onAction({ type: 'code', change: c.id, version: p.version });
          }}
        >
          {t('fu39.send')}
        </Button>
        {store.queued && (
          <p role="status" data-queued-change={store.queued.change} style={{ margin: 0 }}>
            {t('fu39.queued', {
              change: store.queued.change,
              version: new Intl.NumberFormat(locale).format(store.queued.version),
            })}
          </p>
        )}
      </section>
    </Panel>
  );
}
