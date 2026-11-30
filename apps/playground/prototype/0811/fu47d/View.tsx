import { useT } from '@buffcore/i18n/react';
import { useId } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import {
  bodyText,
  captionText,
  panelSurface,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { PolicySwitch } from './PolicySwitch.tsx';
import { type Control, cause, controls, policies, type Store } from './store.ts';
export const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const target = {
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  height: 'auto',
  whiteSpace: 'normal',
  paddingBlock: 'var(--space-2)',
  maxInlineSize: '100%',
  overflowWrap: 'anywhere',
} as const;
function Unavailable({
  control,
  store,
  onRead,
}: {
  control: Control;
  store: Store;
  onRead: (control: Control) => void;
}) {
  const t = useT();
  const id = useId();

  const why = cause(store, control);
  const policy = control === 'validation' || control === 'fallback';
  return (
    <section
      aria-labelledby={id}
      data-control={control}
      data-cause={why}
      data-reading={store.reading === control}
      style={{
        ...panelSurface,
        ...stack,
        padding: 'var(--space-4)',
      }}
    >
      <div
        id={id}
        style={{ ...bodyText, color: 'var(--text-strong)', fontWeight: 'var(--weight-semibold)' }}
      >
        {t(`fu47.${control}`)}
      </div>
      <div style={{ minInlineSize: 0 }}>
        {policy ? (
          <PolicySwitch
            on={policies[control]}
            label={t(`fu47.${control}`)}
            describedBy={`${id}-reason`}
          />
        ) : (
          <Button
            disabled
            variant="secondary"
            size="lg"
            style={target}
            aria-describedby={`${id}-reason`}
          >
            {t(`fu47.${control}`)}
          </Button>
        )}
      </div>
      <Button
        data-explain
        variant="ghost"
        size="lg"
        style={target}
        aria-label={t('fu47.whyLabel', { control: t(`fu47.${control}`) })}
        aria-describedby={`${id}-cause ${id}-reason`}
        onFocus={() => onRead(control)}
        onClick={() => onRead(control)}
      >
        {t('fu47.why')}
      </Button>
      <strong id={`${id}-cause`} style={captionText}>
        {t(`fu47.cause.${why}`)}
      </strong>
      <p id={`${id}-reason`} data-reason style={{ margin: 0 }}>
        {t(`fu47.reason.${control === 'live' ? why : control}`)}
      </p>
    </section>
  );
}
export function UnavailableView({
  store,
  onRead,
}: {
  store: Store;
  onRead: (control: Control) => void;
}) {
  const t = useT();
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu47.drawn')}</span>
        <h1 style={{ margin: 0, color: 'var(--text-strong)', fontSize: 'var(--font-size-title)' }}>
          {t('fu47.title')}
        </h1>
        <p style={{ margin: 0 }}>{t('fu47.intro')}</p>
      </header>
      {(['frame', 'agents'] as const).map((section, index) => (
        <section key={section} style={stack} aria-labelledby={`fu47-${section}`}>
          <h2 id={`fu47-${section}`} style={{ margin: 0, fontSize: 'var(--font-size-body)' }}>
            {t(`fu47.${section}`)}
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
            {controls.slice(index * 3, index * 3 + 3).map((control) => (
              <div
                key={control}
                style={{ flex: '1 1 calc(var(--space-6) * 12)', minInlineSize: 0 }}
              >
                <Unavailable control={control} store={store} onRead={onRead} />
              </div>
            ))}
          </div>
        </section>
      ))}
      <p style={{ margin: 0 }}>{t('fu47.boundary')}</p>
    </main>
  );
}
