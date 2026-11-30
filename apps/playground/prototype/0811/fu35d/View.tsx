import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../../../packages/admin-shell/src/components/Panel.tsx';
import {
  bodyText,
  captionText,
  monoText,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import {
  type Action,
  canConfirm,
  canRecord,
  excluded,
  files,
  fingerprint,
  type Store,
} from './store.ts';

export const buttonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-2)',
} as const;
const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
const codeStyle = { ...monoText, overflowWrap: 'anywhere' } as const;

/** Isolated save drawing: only props and callbacks; no git or production actions. */
export function SaveView({
  store,
  onAction,
  onReload,
}: {
  store: Store;
  onAction: (action: Action) => void;
  onReload: () => void;
}) {
  const t = useT();
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu35.drawn')}</span>
        <h1 style={{ margin: 0, color: 'var(--text-strong)', fontSize: 'var(--font-size-title)' }}>
          {t(store.screen === 'snapshot' ? 'fu35.snapshotTitle' : 'fu35.title')}
        </h1>
        {store.state !== 'unknown' && (
          <p style={{ margin: 0 }}>
            {t(store.screen === 'snapshot' ? 'fu35.snapshotLead' : 'fu35.lead')}
          </p>
        )}
      </header>
      {store.screen === 'snapshot' ? (
        <Panel title={t('fu35.snapshotTitle')}>
          <code translate="no" style={codeStyle}>
            {fingerprint(store)}
          </code>
          <Button
            size="lg"
            style={buttonStyle}
            disabled={!store.saved}
            onClick={() => onAction({ type: 'snapshot' })}
          >
            {t('fu35.snapshot')}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            style={buttonStyle}
            onClick={() => onAction({ type: 'back' })}
          >
            {t('fu35.back')}
          </Button>
        </Panel>
      ) : (
        <>
          <p role="status" style={{ margin: 0, fontWeight: 'var(--weight-heading)' }}>
            {t(`fu35.state.${store.state}`)}
          </p>
          {store.state === 'unknown' ? (
            <Panel title={t('fu35.state.unknown')}>
              <p style={{ margin: 0 }}>{t('fu35.unknownNote')}</p>
              <Button size="lg" style={buttonStyle} onClick={onReload}>
                {t('fu35.reload')}
              </Button>
            </Panel>
          ) : (
            <>
              <div
                style={{
                  ...stack,
                  gridTemplateColumns:
                    'repeat(auto-fit, minmax(min(100%, calc(var(--space-6) * 18)), 1fr))',
                }}
              >
                <FileSet store={store} onAction={onAction} />
                <Panel title={t('fu35.excluded')}>
                  <p style={{ margin: 0 }}>{t('fu35.excludeNote')}</p>
                  <ul style={{ ...stack, listStyle: 'none', padding: 0, margin: 0 }}>
                    {excluded.map((file) => (
                      <li key={file.path} style={stack}>
                        <code translate="no" style={codeStyle}>
                          {file.path}
                        </code>
                        <span>{t(`fu35.${file.reason}`)}</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
              <SaveActions store={store} onAction={onAction} />
            </>
          )}
        </>
      )}
    </main>
  );
}

function FileSet({ store, onAction }: { store: Store; onAction: (action: Action) => void }) {
  const t = useT();
  const { locale } = useLocale();
  const editable = ['preview', 'reviewed', 'changed', 'refused', 'retry'].includes(store.state);
  return (
    <Panel title={t('fu35.proposed')}>
      <span>
        {t(`fu35.count.${store.selected.length === 1 ? 'one' : 'other'}`, {
          count: new Intl.NumberFormat(locale).format(store.selected.length),
        })}
      </span>
      <ul style={{ ...stack, listStyle: 'none', margin: 0, padding: 0 }}>
        {files.map((file) => (
          <li key={file.id}>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                minBlockSize: 'var(--control-lg)',
                paddingBlock: 'var(--space-2)',
              }}
            >
              <input
                type="checkbox"
                checked={store.selected.includes(file.id)}
                disabled={!editable}
                onChange={() => onAction({ type: 'toggle', id: file.id })}
              />
              <span style={{ ...stack, gap: 'var(--space-1)' }}>
                <code translate="no" style={codeStyle}>
                  {file.path}
                </code>
                <span>{t(`fu35.${file.kind}`)}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <span style={captionText}>{t('fu35.identity')}</span>
      <code translate="no" style={codeStyle}>
        {fingerprint(store)}
      </code>
      {store.reviewed && (
        <>
          <span style={captionText}>{t('fu35.reviewedIdentity')}</span>
          <code translate="no" style={codeStyle}>
            {store.reviewed.fingerprint}
          </code>
        </>
      )}
    </Panel>
  );
}

function SaveActions({ store, onAction }: { store: Store; onAction: (action: Action) => void }) {
  const t = useT();
  return (
    <section aria-label={t('fu35.title')} style={stack}>
      {store.state === 'refused' && (
        <Panel title={t('fu35.hookFile')}>
          <code translate="no" style={codeStyle}>
            {files[1].path}
          </code>
          <p style={{ margin: 0 }}>{t('fu35.hookReason')}</p>
          <Button size="lg" style={buttonStyle} onClick={() => onAction({ type: 'retry' })}>
            {t('fu35.retry')}
          </Button>
        </Panel>
      )}
      {store.state === 'retry' && <p style={{ margin: 0 }}>{t('fu35.retryNote')}</p>}
      {['preview', 'changed'].includes(store.state) && (
        <>
          {store.selected.length === 0 && <p style={{ margin: 0 }}>{t('fu35.empty')}</p>}
          <Button
            size="lg"
            style={buttonStyle}
            disabled={store.selected.length === 0}
            onClick={() => onAction({ type: 'review' })}
          >
            {t('fu35.review')}
          </Button>
        </>
      )}
      {['reviewed', 'retry'].includes(store.state) && (
        <Button
          size="lg"
          style={buttonStyle}
          disabled={!canConfirm(store)}
          onClick={() => onAction({ type: 'confirm' })}
        >
          {t(store.state === 'retry' ? 'fu35.retrySave' : 'fu35.confirm')}
        </Button>
      )}
      {store.saved && (
        <Panel title={t('fu35.savedFiles')}>
          <ul style={{ ...stack, margin: 0, padding: 0, listStyle: 'none' }}>
            {store.saved.files.map((id) => (
              <li key={id}>
                <code translate="no" style={codeStyle}>
                  {files.find((file) => file.id === id)?.path}
                </code>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {store.state === 'stale' && (
        <>
          <p style={{ margin: 0 }}>{t('fu35.staleNote')}</p>
          <Button size="lg" style={buttonStyle} onClick={() => onAction({ type: 'openSnapshot' })}>
            {t('fu35.snapshotDoor')}
          </Button>
        </>
      )}
      {store.saved &&
        (store.recorded ? (
          <p role="status">{t('fu35.recorded')}</p>
        ) : (
          <>
            {!canRecord(store) && (
              <p id="fu35-version-reason" style={{ margin: 0 }}>
                {t('fu35.versionReason')}
              </p>
            )}
            <Button
              size="lg"
              variant={store.state === 'stale' ? 'secondary' : 'primary'}
              style={buttonStyle}
              disabled={!canRecord(store)}
              aria-describedby={!canRecord(store) ? 'fu35-version-reason' : undefined}
              onClick={() => onAction({ type: 'record' })}
            >
              {t('fu35.record')}
            </Button>
          </>
        ))}
    </section>
  );
}
