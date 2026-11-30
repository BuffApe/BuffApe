// A numbered list of steps: a pip with the number (a check when done), a title and what happens.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText } from '../../../components/styles.ts';
import { muted, strong } from './parts.tsx';

export type StepState = 'done' | 'now' | 'next' | 'wait';

/** The step's pip: its number, a check when done, a clock when it waits. */
function Pip({ state, n }: { state: StepState; n: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        flex: 'none',
        width: 'var(--control-sm)',
        height: 'var(--control-sm)',
        borderRadius: 'var(--radius-pill)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 'var(--font-size-label)',
        fontWeight: 'var(--weight-bold)',
        background: state === 'now' ? 'var(--brand-solid)' : 'transparent',
        color: state === 'now' ? 'var(--brand-on-solid)' : 'var(--text-body)',
        border: `var(--border-width-hairline) solid ${state === 'now' ? 'transparent' : 'var(--border-default)'}`,
      }}
    >
      {state === 'done' ? (
        <Icon name="check" size="var(--icon-sm)" />
      ) : state === 'wait' ? (
        <Icon name="clock" size="var(--icon-sm)" />
      ) : (
        n
      )}
    </span>
  );
}

/** Steps in order: a pip with the number (a check when done), a title and what happens. */
export function Steps({
  items,
}: {
  items: readonly { state: StepState; title: ReactNode; detail?: ReactNode }[];
}) {
  const t = useT();
  return (
    <ol
      style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-3)' }}
    >
      {items.map((s, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps are fixed
        <li key={n} aria-current={s.state === 'now' || s.state === 'wait' ? 'step' : undefined}>
          <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
            <Pip state={s.state} n={n + 1} />
            <span style={{ display: 'grid', gap: 'var(--space-1)', minWidth: 0 }}>
              <strong style={{ ...bodyText, ...strong }}>
                {s.title}
                {s.state === 'now' && (
                  <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>
                    {' '}
                    {t('studio.later.step.now')}
                  </span>
                )}
              </strong>
              {s.detail && <span style={muted}>{s.detail}</span>}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
