import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { captionText } from '../../../components/styles.ts';

/**
 * Explain how assignments, validation and model settings take effect.
 */
const POLICIES: readonly [string, IconName][] = [
  ['studio.loop.agents.fallback', 'circle-check'],
  ['studio.loop.agents.crossLine', 'info'],
  ['studio.loop.agents.commitOverrides', 'info'],
];

export function AgentPolicies() {
  const t = useT();
  return (
    <ul
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 'var(--space-4) var(--space-5)',
        display: 'grid',
        gap: 'var(--space-2)',
        borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      {POLICIES.map(([key, icon]) => (
        <li
          key={key}
          style={{
            ...captionText,
            fontWeight: 'var(--weight-regular)',
            display: 'flex',
            gap: 'var(--space-2)',
            alignItems: 'center',
          }}
        >
          <Icon name={icon} size="var(--icon-sm)" />
          <span>{t(key)}</span>
        </li>
      ))}
    </ul>
  );
}
