import { useT } from '@buffcore/i18n/react';
import type { Left } from './prototype-bridge.ts';

/** What the studio left out of the app's journey list, one plain sentence each. */
export function LeftOut({ left }: { left?: readonly Left[] }) {
  const t = useT();
  if (!left?.length) return null;
  return (
    <ul
      data-prototype-left-out
      role="status"
      style={{ margin: 0, paddingInlineStart: 'var(--space-4)' }}
    >
      {left.map((item, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a short static list, never reordered
        <li key={`${item.reason}:${item.key ?? ''}:${index}`}>
          {t(`studio.prototype.left.${item.reason}`, {
            key: item.key ?? '',
            count: item.count ?? 0,
            limit: item.limit ?? 0,
          })}
        </li>
      ))}
    </ul>
  );
}
