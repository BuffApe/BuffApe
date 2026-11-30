import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { usePlaces } from '../../app/places.ts';
import { Unavailable } from './Unavailable.tsx';

/** Not built; today's facts report viewer rights, but no destination or release readiness. */
export function LiveUnavailable({
  compact,
  children,
}: {
  compact: boolean;
  children: (describedBy: string) => ReactNode;
}) {
  const t = useT();
  const viewer = usePlaces()?.state.viewer;
  const missingRight =
    viewer && viewer.rights !== 'all' && !viewer.rights.includes('approve:release');
  const status = missingRight ? 'rights' : 'unknown';
  const page = t('studio.frame.page.live');
  return (
    <Unavailable
      control={page}
      cause="notBuilt"
      compact={compact}
      reason={
        <>
          <span>{t('studio.unavailable.reason.live', { page })}</span>
          <strong>{t(`studio.unavailable.cause.${status}`)}</strong>
          <span>{t(`studio.unavailable.reason.${status}`)}</span>
          <span>{t('studio.unavailable.reason.setup')}</span>
        </>
      }
    >
      {children}
    </Unavailable>
  );
}
