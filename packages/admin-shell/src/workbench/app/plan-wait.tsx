import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { EmptyState, Loading } from '../../components/states.tsx';
import { useReadAge } from './useReadAge.ts';

/** A cold studio can answer before its plan reader does; the wait is loading, and it ends. */
export function PlanWait() {
  const t = useT();
  const [since] = useState(() => performance.now());
  const age = useReadAge(since);
  if (typeof age === 'number')
    return <EmptyState title={t('workbench.trouble.noPlan', { count: age })} />;
  return age === 'checking' ? <Loading label={t('workbench.trouble.checking')} /> : <Loading />;
}
