import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../../../packages/admin-shell/src/components/Panel.tsx';
import {
  bodyText,
  captionText,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import type { Action, Store } from './store.ts';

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

/** The proposed canvas and its messages, with no production preview resolution. */
export function PreviewView({ store, onAction }: Props) {
  const t = useT();
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu38.drawn')}</span>
        <h1 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
          {t('fu38.title')}
        </h1>
        <p style={{ margin: 0 }}>{t('fu38.intro')}</p>
      </header>
      <fieldset
        aria-label={t('fu38.choice')}
        style={{ ...row, margin: 0, padding: 0, border: 0, minInlineSize: 0 }}
      >
        {(['app', 'console'] as const).map((focus) => (
          <Button
            key={focus}
            size="lg"
            style={buttonStyle}
            variant={store.focus === focus ? 'primary' : 'secondary'}
            aria-pressed={store.focus === focus}
            onClick={() => onAction({ type: 'focus', focus })}
          >
            {t(`fu38.${focus}`)}
          </Button>
        ))}
      </fieldset>
      {store.focus === 'app' ? (
        <AppFrame store={store} onAction={onAction} />
      ) : (
        <ConsolePreview store={store} onAction={onAction} />
      )}
    </main>
  );
}

function ConsolePreview({ store, onAction }: Props) {
  const t = useT();
  const console = store.console;
  return (
    <Panel title={t(store.viewer ? 'fu38.viewer' : 'fu38.console')}>
      <section aria-busy={console.kind === 'loading'} style={stack}>
        <h2
          data-preview-status
          role={console.kind === 'unreachable' ? 'alert' : 'status'}
          style={{ margin: 0, fontSize: 'var(--font-size-body-lg)' }}
        >
          {t(`fu38.status.${console.kind}`)}
        </h2>
        <p style={{ margin: 0 }}>{t(`fu38.reason.${console.kind}`)}</p>
        {console.kind !== 'missing' && (
          <dl style={{ margin: 0 }}>
            <dt style={captionText}>{t('fu38.source')}</dt>
            <dd translate="no" style={{ margin: 0 }}>
              {console.scene}
            </dd>
          </dl>
        )}
        {console.kind === 'ready' && (
          <>
            <ConsoleFrame scene={console.scene} />
            <Button
              size="lg"
              style={buttonStyle}
              onClick={() => onAction({ type: 'viewer', open: !store.viewer })}
            >
              {t(store.viewer ? 'fu38.close' : 'fu38.open')}
            </Button>
          </>
        )}
        {console.kind === 'unreachable' && (
          <Button size="lg" style={buttonStyle} onClick={() => onAction({ type: 'retry' })}>
            {t('fu38.retry')}
          </Button>
        )}
      </section>
    </Panel>
  );
}

/** A local sample frame, also used by the sample viewer; never another product's console. */
function ConsoleFrame({ scene }: { scene: string }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <section
      aria-label={t('fu38.frame')}
      data-console-frame={scene}
      style={{
        ...stack,
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        borderRadius: 'var(--radius-md)',
        padding: 'var(--space-4)',
        background: 'var(--surface-canvas)',
      }}
    >
      <strong>{t('fu38.overview')}</strong>
      <p style={{ margin: 0 }}>{t('fu38.sample')}</p>
      <span>{t('fu38.count', { count: new Intl.NumberFormat(locale).format(3) })}</span>
    </section>
  );
}

function AppFrame({ store, onAction }: Props) {
  const t = useT();
  return (
    <Panel title={t('fu38.appFrame')}>
      <div style={row}>
        {(['welcome', 'details'] as const).map((screen) => (
          <Button
            key={screen}
            size="lg"
            variant={store.appScreen === screen ? 'primary' : 'secondary'}
            style={buttonStyle}
            aria-pressed={store.appScreen === screen}
            onClick={() => onAction({ type: 'screen', screen })}
          >
            {t(`fu38.screen.${screen}`)}
          </Button>
        ))}
      </div>
      <section data-app-screen={store.appScreen} style={stack}>
        <strong>{t(`fu38.screen.${store.appScreen}`)}</strong>
        <p style={{ margin: 0 }}>{t('fu38.appCopy')}</p>
      </section>
    </Panel>
  );
}
