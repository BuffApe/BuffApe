import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../../../packages/admin-shell/src/components/Panel.tsx';
import {
  bodyText,
  captionText,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { type Action, canRecord, type Source, type Store } from './store.ts';

export const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const buttonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;
export const row = { display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' } as const;
export type Props = { store: Store; onAction: (action: Action) => void };

/** Props and callbacks only; all process results belong to the sample store. */
export function SnapshotView(props: Props) {
  const { store, onAction } = props;
  const t = useT();
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu37.drawn')}</span>
        <h1 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
          {t('fu37.title')}
        </h1>
        <p style={{ margin: 0 }}>{t('fu37.intro')}</p>
      </header>
      <Panel title={t('fu37.source')}>
        <Identity source={store.source} />
        {store.dirty && (
          <>
            <p role="status" style={{ margin: 0 }}>
              {t('fu37.unsaved')}
            </p>
            <Button size="lg" style={buttonStyle} onClick={() => onAction({ type: 'save' })}>
              {t('fu37.save')}
            </Button>
          </>
        )}
      </Panel>
      <SnapshotResult {...props} />
      <Panel title={t('fu37.record')}>
        <p id="fu37-record-reason" style={{ margin: 0 }}>
          {t(store.status === 'recorded' ? 'fu37.status.recorded' : 'fu37.hold')}
        </p>
        <Button
          size="lg"
          style={buttonStyle}
          disabled={!canRecord(store)}
          aria-describedby="fu37-record-reason"
          onClick={() => onAction({ type: 'record' })}
        >
          {t('fu37.record')}
        </Button>
      </Panel>
      <Panel title={t('fu37.approve')}>
        <p style={{ margin: 0 }}>{t('fu37.approval')}</p>
      </Panel>
    </main>
  );
}

function Identity({ source }: { source: Source }) {
  const t = useT();
  return (
    <dl style={{ ...stack, margin: 0, gap: 'var(--space-1)' }}>
      <dt style={captionText}>{t('fu37.checkout')}</dt>
      <dd translate="no" style={{ margin: 0 }}>
        {source.checkout}
      </dd>
      <dt style={captionText}>{t('fu37.commit')}</dt>
      <dd translate="no" style={{ margin: 0 }}>
        {source.commit}
      </dd>
    </dl>
  );
}

function SnapshotResult({ store, onAction }: Props) {
  const t = useT();
  const { locale } = useLocale();
  const mismatch = store.status === 'passed' && !canRecord(store);
  const retry = ['serversNeeded', 'stopped', 'failed'].includes(store.status);
  return (
    <Panel title={t('fu37.snapshot')}>
      <p
        role={store.status === 'failed' || mismatch ? 'alert' : 'status'}
        data-snapshot-status
        style={{ margin: 0 }}
      >
        {t(
          store.dirty ? 'fu37.unsaved' : mismatch ? 'fu37.mismatch' : `fu37.status.${store.status}`,
        )}
      </p>
      {store.status === 'running' && store.run && <Identity source={store.run} />}
      {store.proof && (
        <section aria-label={t('fu37.proof')} style={stack}>
          <strong>{t('fu37.proof')}</strong>
          <Identity source={store.proof} />
        </section>
      )}
      {store.failedScenes.length > 0 && (
        <section aria-label={t('fu37.failed')}>
          <p style={{ margin: 0 }}>
            {t('fu37.count', {
              count: new Intl.NumberFormat(locale).format(store.failedScenes.length),
            })}
          </p>
          <ul>
            {store.failedScenes.map((scene) => (
              <li key={scene} translate="no">
                {scene}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div style={row}>
        <Button
          size="lg"
          style={buttonStyle}
          variant={canRecord(store) ? 'secondary' : 'primary'}
          disabled={store.dirty || store.status === 'running'}
          onClick={() => onAction({ type: 'snapshot' })}
        >
          {t(retry ? 'fu37.retry' : 'fu37.snapshot')}
        </Button>
        {store.status === 'running' && (
          <Button
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() => onAction({ type: 'stop' })}
          >
            {t('fu37.stop')}
          </Button>
        )}
      </div>
    </Panel>
  );
}
