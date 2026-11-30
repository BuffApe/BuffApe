import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../../../packages/admin-shell/src/components/Panel.tsx';
import {
  bodyText,
  captionText,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { TextField } from '../../../../../packages/admin-shell/src/components/TextField.tsx';
import {
  type Action,
  firstReason,
  prerequisites,
  type Store,
  validAddress,
  validDestination,
} from './store.ts';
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

/** Props only. onAction receives local store actions, never a deploy callback. */
export function ReleaseView({
  store: s,
  onAction,
}: {
  store: Store;
  onAction: (a: Action) => void;
}) {
  const t = useT();
  const reason = firstReason(s);
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu41.drawn')}</span>
        <h1 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
          {t('fu41.title')}
        </h1>
        <p style={{ margin: 0 }}>{t('fu41.intro')}</p>
      </header>
      <Panel title={t('fu41.where')}>
        <div style={stack}>
          <TextField
            label={t('fu41.destination')}
            help={t('fu41.destinationHelp')}
            value={s.destination}
            onChange={(value) => onAction({ type: 'destination', value })}
          />
          <TextField
            label={t('fu41.address')}
            help={t('fu41.addressHelp')}
            value={s.address}
            error={s.address && !validAddress(s.address) ? t('fu41.reason.invalid') : undefined}
            onChange={(value) => onAction({ type: 'address', value })}
          />
          <div style={row}>
            <Button
              variant="secondary"
              size="lg"
              style={buttonStyle}
              disabled={!validDestination(s.destination) || !validAddress(s.address)}
              onClick={() => onAction({ type: 'review' })}
            >
              {t('fu41.reviewButton')}
            </Button>
          </div>
        </div>
      </Panel>
      <Panel title={t('fu41.prerequisites')}>
        <div style={stack}>
          <span style={captionText}>{t('fu41.main')}</span>
          <code translate="no" style={{ overflowWrap: 'anywhere' }}>
            {s.main}
          </code>
          <dl style={{ ...stack, margin: 0 }}>
            {prerequisites(s).map((p) => (
              <div key={p.key} data-prerequisite={p.key} data-result={p.reason} style={stack}>
                <dt style={{ color: 'var(--text-strong)', fontWeight: 'var(--weight-semibold)' }}>
                  {t(`fu41.key.${p.key}`)}
                </dt>
                <dd style={{ margin: 0 }}>{t(`fu41.reason.${p.reason}`)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Panel>
      <section style={stack}>
        <strong
          id="release-reason"
          role="status"
          aria-live="polite"
          data-reason={reason ?? 'ready'}
        >
          {t(s.decided ? 'fu41.decided' : reason ? `fu41.reason.${reason}` : 'fu41.ready')}
        </strong>
        <div style={row}>
          <Button
            size="lg"
            style={buttonStyle}
            aria-describedby="release-reason"
            disabled={Boolean(reason) || s.decided}
            onClick={() => onAction({ type: 'decide' })}
          >
            {t('fu41.decide')}
          </Button>
        </div>
      </section>
    </main>
  );
}
