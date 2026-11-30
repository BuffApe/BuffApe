// Decisions that need a person, such as a prototype or release ready for review.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Eyebrow, useTx } from './parts.tsx';
import type { Wait } from './types.ts';

export function Waiting({
  list,
  onAction,
  onPrototype,
  onChange,
  cards,
}: {
  list: readonly Wait[];
  onAction?: (action: string) => void;
  onPrototype?: (change: string, version?: number) => void;
  /** Opens the change, for a turn that stopped. */
  onChange?: (change: string) => void;
  cards?: ReactNode[];
}) {
  const t = useT();
  const tx = useTx();
  if (!list.length && !cards?.length) return null;
  return (
    <section aria-labelledby="studio-waiting" style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <Eyebrow as="h2" id="studio-waiting">
        {t('studio.later.waiting')}
      </Eyebrow>
      <ul
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-2)',
        }}
      >
        {list.map((w) => (
          <li key={`${w.kind}${w.change ?? w.ref ?? ''}`} style={{ minInlineSize: 0 }}>
            <Button
              onClick={() => {
                if (w.change && w.kind === 'turn-stopped') onChange?.(w.change);
                else if (w.change) onPrototype?.(w.change, w.count);
                else onAction?.(`wait.${w.kind}`);
              }}
              disabled={w.kind === 'turn-stopped' ? !onChange : w.change ? !onPrototype : !onAction}
              variant="secondary"
              size="sm"
              style={{
                maxInlineSize: '100%',
                justifyContent: 'flex-start',
                textAlign: 'start',
                background: 'var(--brand-tint)',
                borderColor: 'var(--brand-border)',
                minBlockSize: w.change ? 'var(--target)' : 'var(--control-md)',
              }}
              iconEnd="chevron-right"
            >
              <span style={{ display: 'inline-flex', color: 'var(--brand-ink)' }}>
                <Icon name={w.sealed ? 'shield-check' : 'eye'} size="var(--icon-sm)" />
              </span>
              <span style={{ minWidth: 0 }}>
                {tx(
                  w.kind === 'prototype-approval'
                    ? 'studio.work.wait.prototype'
                    : w.kind === 'turn-stopped'
                      ? 'studio.work.wait.stopped'
                      : `studio.later.wait.${w.kind}`,
                  { ref: w.ref ?? '' },
                  { count: w.count ?? 0 },
                )}
              </span>
            </Button>
          </li>
        ))}
        {cards}
      </ul>
    </section>
  );
}
