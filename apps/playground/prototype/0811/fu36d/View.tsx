import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../../../packages/admin-shell/src/components/Panel.tsx';
import {
  bodyText,
  captionText,
} from '../../../../../packages/admin-shell/src/components/styles.ts';
import { type Action, agentChoosesDesign, effective, levels, type Store } from './store.ts';

export const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const buttonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;
const columns = {
  ...stack,
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, calc(var(--space-6) * 18)), 1fr))',
} as const;

/** Props in, drawing out: this view never changes real authority. */
type Props = {
  store: Store;
  onAction: (action: Action) => void;
};
export function LevelsView(props: Props) {
  const t = useT();
  return (
    <main style={{ ...bodyText, ...stack, padding: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      <header style={stack}>
        <span style={captionText}>{t('fu36.drawn')}</span>
        <h1 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
          {t('fu36.title')}
        </h1>
        <p style={{ margin: 0 }}>{t('fu36.intro')}</p>
      </header>
      <Panel title={t('fu36.choices')}>
        <SaveStatus {...props} />
        <LevelChoices {...props} />
      </Panel>
      <DesignPromises store={props.store} />
      <PersonOnly />
    </main>
  );
}

function SaveStatus({ store, onAction }: Props) {
  const t = useT();
  const current = effective(store);
  const changed = store.proposed !== store.committed;
  return (
    <>
      <div style={{ ...stack, display: 'flex', flexWrap: 'wrap' }}>
        {(['proposed', 'committed', 'effective'] as const).map((kind) => (
          <div key={kind} data-level={kind} style={{ ...stack, gap: 'var(--space-1)', flex: 1 }}>
            <span style={captionText}>{t(`fu36.${kind}`)}</span>
            <strong>{t(`fu36.level.${kind === 'effective' ? current : store[kind]}`)}</strong>
          </div>
        ))}
      </div>
      <p role={store.status === 'refused' ? 'alert' : 'status'} style={{ margin: 0 }}>
        {t(`fu36.status.${store.status}`)}
      </p>
      <p style={{ margin: 0 }}>{t('fu36.scope')}</p>
      {changed && (
        <p data-timing style={{ margin: 0, fontWeight: 'var(--weight-heading)' }}>
          {t(current === store.proposed ? 'fu36.downgrade' : 'fu36.upgrade')}
        </p>
      )}
      {store.status === 'refused' && (
        <Button size="lg" style={buttonStyle} onClick={() => onAction({ type: 'retry' })}>
          {t('fu36.retry')}
        </Button>
      )}
      {store.status === 'pending' && (
        <p id="fu36-hold" style={{ margin: 0 }}>
          {t('fu36.hold')}
        </p>
      )}
    </>
  );
}

function LevelChoices({ store, onAction }: Props) {
  const t = useT();
  return (
    <fieldset
      aria-label={t('fu36.choices')}
      style={{ ...columns, border: 0, padding: 0, margin: 0 }}
    >
      {levels.map((level) => (
        <Button
          key={level}
          size="lg"
          variant={store.proposed === level ? 'tonal' : 'secondary'}
          aria-label={t(`fu36.level.${level}`)}
          aria-pressed={store.proposed === level}
          aria-describedby={`fu36-description-${level}${store.status === 'pending' ? ' fu36-hold' : ''}`}
          disabled={store.status === 'pending'}
          onClick={() => onAction({ type: 'choose', level })}
          style={{
            ...buttonStyle,
            ...stack,
            textAlign: 'start',
            alignContent: 'start',
            justifyContent: 'stretch',
          }}
        >
          <strong>{t(`fu36.level.${level}`)}</strong>
          <span id={`fu36-description-${level}`} style={{ fontWeight: 'var(--weight-regular)' }}>
            {t(`fu36.description.${level}`)}
          </span>
        </Button>
      ))}
    </fieldset>
  );
}

function DesignPromises({ store }: Pick<Props, 'store'>) {
  const t = useT();
  const current = effective(store);
  return (
    <section aria-label={t('fu36.design')} style={stack}>
      <h2 style={{ margin: 0, fontSize: 'var(--font-size-body)' }}>{t('fu36.design')}</h2>
      <div style={columns}>
        {(['brand', 'prototype'] as const).map((step) => (
          <Panel key={step} title={t(`fu36.${step}`)}>
            <strong data-design-seal={step}>
              {t(agentChoosesDesign(store) ? 'fu36.agentSeal' : 'fu36.personSeal')}
            </strong>
            <p style={{ margin: 0 }}>{t(`fu36.design.${current}`)}</p>
            <p style={{ ...captionText, margin: 0 }}>{t('fu36.named')}</p>
          </Panel>
        ))}
      </div>
    </section>
  );
}

function PersonOnly() {
  const t = useT();
  return (
    <Panel title={t('fu36.personOnly')}>
      <ul style={{ ...stack, listStyle: 'none', margin: 0, padding: 0 }}>
        {(['release', 'money', 'people'] as const).map((door) => (
          <li key={door} data-person-door={door} style={{ ...stack, gap: 'var(--space-1)' }}>
            <strong>{t(`fu36.${door}`)}</strong>
            <span>{t('fu36.only')}</span>
          </li>
        ))}
      </ul>
      <p style={{ margin: 0 }}>{t('fu36.boundary')}</p>
    </Panel>
  );
}
