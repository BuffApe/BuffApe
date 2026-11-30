import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import {
  bodyText,
  captionText,
  panelSurface,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { type Action, canAssign, type Store } from './store.ts';
export const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const row = { display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' } as const;
export const buttonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-2)',
  overflowWrap: 'anywhere',
} as const;
const heading = {
  margin: 0,
  color: 'var(--text-strong)',
  fontSize: 'var(--font-size-body)',
} as const;
export function AgentSetupView({
  store: s,
  onAction,
}: {
  store: Store;
  onAction: (a: Action) => void;
}) {
  const t = useT();
  const status =
    s.readiness === 'missing'
      ? s.desktopReported
        ? 'desktop'
        : 'missing'
      : s.readiness === 'ready'
        ? 'ready'
        : s.path;
  const title = status === 'missing' ? 'missing' : `${status}Title`;
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu43.drawn')}</span>
        <h1 style={{ ...heading, fontSize: 'var(--font-size-title)' }}>{t('fu43.title')}</h1>
        <p style={{ margin: 0 }}>{t('fu43.lead')}</p>
      </header>
      <section
        aria-labelledby="availability"
        style={{ ...panelSurface, ...stack, padding: 'var(--space-4)' }}
      >
        <h2 id="availability" style={heading}>
          {t(`fu43.${title}`)}
        </h2>
        <p data-guidance style={{ margin: 0 }}>
          {t(`fu43.${status}Body`)}
        </p>
        {status === 'native' && (
          <p data-admin-step style={{ margin: 0 }}>
            {t('fu43.nativeStep')}
          </p>
        )}
        <strong data-desktop>{t('fu43.desktop')}</strong>
        <p style={{ margin: 0 }}>{t('fu43.evidence')}</p>
        <p style={{ margin: 0 }}>{t('fu43.boundary')}</p>
        {status === 'missing' && (
          <div style={row}>
            <Button
              variant="secondary"
              size="lg"
              style={buttonStyle}
              onClick={() => onAction({ type: 'desktopReport' })}
            >
              {t('fu43.report')}
            </Button>
          </div>
        )}
        <fieldset
          style={{ ...row, margin: 0, padding: 0, border: 0, minInlineSize: 0 }}
          aria-label={t('fu43.path')}
        >
          {(['native', 'wsl'] as const).map((path) => (
            <Button
              key={path}
              variant="secondary"
              size="lg"
              style={buttonStyle}
              aria-pressed={s.path === path}
              onClick={() => onAction({ type: 'path', value: path })}
            >
              {t(`fu43.${path}`)}
            </Button>
          ))}
        </fieldset>
        <span data-route>{t(`fu43.route.${s.path}`)}</span>
      </section>
      <section style={{ ...panelSurface, ...stack, padding: 'var(--space-4)' }}>
        <h2 data-saved style={heading}>
          {t('fu43.saved')}
        </h2>
        <p style={{ margin: 0 }}>{t('fu43.kept')}</p>
        <div role="status" aria-live="polite" data-check>
          {s.check !== 'idle' ? t(`fu43.${s.check}`) : s.assigned ? t('fu43.assigned') : null}
        </div>
        <div style={row}>
          <Button
            variant="secondary"
            size="lg"
            style={buttonStyle}
            disabled={s.check === 'pending'}
            onClick={() => onAction({ type: 'recheck' })}
          >
            {t('fu43.recheck')}
          </Button>
          <Button
            size="lg"
            style={buttonStyle}
            aria-describedby={!canAssign(s) ? 'assignment-reason' : undefined}
            disabled={!canAssign(s)}
            onClick={() => onAction({ type: 'assign' })}
          >
            {t('fu43.assign')}
          </Button>
        </div>
        {!canAssign(s) && (
          <p id="assignment-reason" style={{ margin: 0 }}>
            {t('fu43.unavailable')}
          </p>
        )}
      </section>
    </main>
  );
}
