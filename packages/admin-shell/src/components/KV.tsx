// KV: facts as key and value pairs.
import { Fragment, type ReactNode } from 'react';
import { bodyText, captionText } from './styles.ts';

export interface KVProps {
  items: readonly (readonly [string, ReactNode])[];
  cols?: number;
}

/** Facts as key and value pairs. */
export function KV({ items, cols = 1 }: KVProps) {
  return (
    <dl
      style={{
        margin: 0,
        display: 'grid',
        gridTemplateColumns: `repeat(${cols}, auto minmax(0,1fr))`,
        gap: 'var(--space-2) var(--space-4)',
      }}
    >
      {items.map(([k, v]) => (
        <Fragment key={k}>
          <dt style={captionText}>{k}</dt>
          <dd
            style={{
              ...bodyText,
              margin: 0,
              color: 'var(--text-strong)',
              overflowWrap: 'anywhere',
            }}
          >
            {v}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}
