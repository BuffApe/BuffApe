import { useLocale, useT } from '@buffcore/i18n/react';
import { useId } from 'react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import {
  bodyText,
  captionText,
  panelSurface,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { type Action, dimensions, type Store } from './store.ts';
export const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const row = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 'var(--space-2)',
  minInlineSize: 0,
} as const;
export const target = {
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  height: 'auto',
  whiteSpace: 'normal',
  overflowWrap: 'anywhere',
  paddingBlock: 'var(--space-2)',
  maxInlineSize: '100%',
} as const;
function Choices<T extends string>({
  name,
  values,
  selected,
  onPick,
}: {
  name: string;
  values: readonly T[];
  selected: T;
  onPick: (value: T) => void;
}) {
  const t = useT();
  const id = useId();
  return (
    <section style={stack} aria-labelledby={id}>
      <strong id={id}>{t(`fu49.${name}`)}</strong>
      <fieldset
        data-choice={name}
        aria-labelledby={id}
        style={{ ...row, border: 0, padding: 0, margin: 0 }}
      >
        {values.map((value) => (
          <Button
            key={value}
            size="lg"
            style={target}
            variant={selected === value ? 'primary' : 'secondary'}
            aria-pressed={selected === value}
            onClick={() => onPick(value)}
          >
            {t(`fu49.${value}`)}
          </Button>
        ))}
      </fieldset>
    </section>
  );
}
export function OrientationView({
  store,
  onAction,
}: {
  store: Store;
  onAction: (action: Action) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const number = new Intl.NumberFormat(locale);
  const [width, height] = dimensions(store);
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu49.drawn')}</span>
        <h1
          style={{
            margin: 0,
            color: 'var(--text-strong)',
            fontSize: 'var(--font-size-title)',
            lineHeight: 'var(--line-height-title)',
          }}
        >
          {t('fu49.title')}
        </h1>
        <p style={{ margin: 0 }}>{t('fu49.intro')}</p>
      </header>
      <Choices
        name="device"
        values={['tablet', 'desktop']}
        selected={store.device}
        onPick={(value) => onAction({ type: 'device', value })}
      />
      <Choices
        name="surface"
        values={['app', 'console']}
        selected={store.surface}
        onPick={(value) => onAction({ type: 'surface', value })}
      />
      <Choices
        name="scene"
        values={['welcome', 'long', 'empty']}
        selected={store.scene}
        onPick={(value) => onAction({ type: 'scene', value })}
      />
      <div style={row}>
        <span data-step role="status">
          {t('fu49.step', { step: number.format(store.step), total: number.format(3) })}
        </span>
        <Button
          size="lg"
          style={target}
          variant="secondary"
          disabled={store.step === 3}
          onClick={() => onAction({ type: 'next' })}
        >
          {t('fu49.nextStep')}
        </Button>
      </div>
      {store.device === 'tablet' ? (
        <Choices
          name="orientation"
          values={['portrait', 'landscape']}
          selected={store.orientation}
          onPick={(value) => onAction({ type: 'rotate', value })}
        />
      ) : (
        <p data-desktop-help style={{ margin: 0 }}>
          {t('fu49.desktopHelp')}
        </p>
      )}
      <figure style={{ ...stack, margin: 0 }}>
        <figcaption data-frame-label>
          {t('fu49.frame', {
            surface: t(`fu49.${store.surface}`),
            scene: t(`fu49.${store.scene}`),
            width: number.format(width),
            height: number.format(height),
          })}
        </figcaption>
        <section
          data-frame
          data-scene={store.scene}
          data-surface={store.surface}
          data-width={width}
          data-height={height}
          data-orientation={store.orientation}
          style={{
            ...panelSurface,
            inlineSize: '100%',
            maxInlineSize: width,
            aspectRatio: `${width} / ${height}`,
            minInlineSize: 0,
            boxSizing: 'border-box',
            overflow: 'auto',
          }}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this bounded frame.
          tabIndex={0}
          aria-label={t('fu49.sample')}
        >
          <div style={{ ...stack, padding: 'var(--space-4)' }}>
            <strong>{t(`fu49.${store.surface}`)}</strong>
            <h2
              style={{
                margin: 0,
                color: 'var(--text-strong)',
                fontSize: 'var(--font-size-heading-3)',
                lineHeight: 'var(--line-height-heading-3)',
              }}
            >
              {t(`fu49.${store.scene}`)}
            </h2>
            <p style={{ margin: 0 }}>
              {t(store.scene === 'empty' ? 'fu49.emptyBody' : 'fu49.copy')}
            </p>
            {store.scene === 'empty' ? (
              <strong>{t('fu49.emptyTitle')}</strong>
            ) : (
              [1, 2, 3, 4, 5, 6, 7, 8].slice(0, store.scene === 'long' ? 8 : 1).map((note) => (
                <article
                  key={note}
                  style={{ ...panelSurface, ...stack, padding: 'var(--space-3)' }}
                >
                  <strong>{t('fu49.note', { number: number.format(note) })}</strong>
                  <p style={{ margin: 0 }}>{t('fu49.noteBody')}</p>
                </article>
              ))
            )}
          </div>
        </section>
        <p style={{ margin: 0 }}>{t('fu49.fit')}</p>
      </figure>
    </main>
  );
}
