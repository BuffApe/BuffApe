import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { Icon } from '../../../../../packages/admin-shell/src/components/Icon.tsx';
import {
  bodyText,
  captionText,
  monoText,
  panelSurface,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { type Action, files, type Store } from './store.ts';
export const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const buttonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-2)',
  overflowWrap: 'anywhere',
} as const;
/** Local layout drawing; callbacks only change an in-memory preview. */
export function BrandSaveView({
  store,
  onAction,
}: {
  store: Store;
  onAction: (action: Action) => void;
}) {
  const t = useT();
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu42.drawn')}</span>
        <h1 style={{ margin: 0, color: 'var(--text-strong)', fontSize: 'var(--font-size-title)' }}>
          {t('fu42.title')}
        </h1>
        <p style={{ margin: 0 }}>{t('fu42.lead')}</p>
      </header>
      {store.screen === 'warning' ? (
        <section
          aria-labelledby="save-title"
          data-card
          style={{
            ...panelSurface,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-start',
            gap: 'var(--space-4)',
            padding: 'var(--space-4)',
            minInlineSize: 0,
          }}
        >
          <div
            data-content
            style={{
              display: 'flex',
              gap: 'var(--space-3)',
              flex: '1 1 calc(var(--space-6) * 18)',
              minInlineSize: 0,
            }}
          >
            <span aria-hidden="true" style={{ flexShrink: 0, color: 'var(--text-muted)' }}>
              <Icon name="git-branch" size="var(--icon-md)" />
            </span>
            <div style={stack}>
              <h2
                id="save-title"
                data-title
                style={{
                  margin: 0,
                  color: 'var(--text-strong)',
                  fontSize: 'var(--font-size-body)',
                  lineHeight: 'var(--line-height-body)',
                }}
              >
                {t('fu42.warning')}
              </h2>
              <FileList />
              <p data-explanation style={{ margin: 0 }}>
                {t('fu42.explanation')}
              </p>
            </div>
          </div>
          <div
            data-action
            style={{
              display: 'grid',
              maxInlineSize: '100%',
              flex: '0 1 calc(var(--space-6) * 12)',
            }}
          >
            <Button
              variant="secondary"
              size="lg"
              style={buttonStyle}
              onClick={() => onAction('review')}
            >
              {t('fu42.action')}
            </Button>
          </div>
        </section>
      ) : (
        <section style={{ ...panelSurface, ...stack, padding: 'var(--space-4)' }}>
          <h2 style={{ margin: 0, fontSize: 'var(--font-size-body)' }}>{t('fu42.review')}</h2>
          <FileList />
          <div>
            <Button
              variant="secondary"
              size="lg"
              style={buttonStyle}
              onClick={() => onAction('back')}
            >
              {t('fu42.back')}
            </Button>
          </div>
        </section>
      )}
    </main>
  );
}
function FileList() {
  const t = useT();
  const { locale } = useLocale();
  return (
    <div data-files style={stack}>
      <span>{t('fu42.count', { count: new Intl.NumberFormat(locale).format(files.length) })}</span>
      <ul
        aria-label={t('fu42.files')}
        style={{ ...stack, listStyle: 'none', margin: 0, padding: 0 }}
      >
        {files.map((file) => (
          <li key={file}>
            <code translate="no" style={{ ...monoText, overflowWrap: 'anywhere' }}>
              {file}
            </code>
          </li>
        ))}
      </ul>
    </div>
  );
}
