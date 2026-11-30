// Beside a call: the checks the product ran on its answer (e.g. a tutoring app's sentence checks), in
// the order it noted them, each passed or failed. Nothing when it noted none.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { monoText } from '../../components/styles.ts';
import { Section } from '../people/Section.tsx';
import type { CallCheck } from './types.ts';

export function CallChecks({ checks }: { checks: readonly CallCheck[] }) {
  const t = useT();
  if (checks.length === 0) return null;
  return (
    <Section title={t('admin.ai.call.checks')}>
      <ul
        style={{
          margin: 0,
          padding: 0,
          listStyle: 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-2)',
        }}
      >
        {checks.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: checks never reorder, and a name may repeat
          <li key={i} style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            <Badge tone={c.passed ? 'success' : 'attention'}>
              {t(c.passed ? 'admin.ai.call.checkPassed' : 'admin.ai.call.checkFailed')}
            </Badge>
            {/* The product's code name, as written. */}
            <span translate="no" style={{ ...monoText, overflowWrap: 'anywhere' }}>
              {c.check}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
