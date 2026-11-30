// The top of a service's page: its status from the last test, in words. A failed test quotes what
// the provider said; untested says it isn't known to work; a running test says so.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { monoText } from '../../../components/styles.ts';
import { useFormat } from '../../../hooks.ts';
import { type ServiceRow, serviceState } from './types.ts';

export function StatusBanner({ service, testing }: { service: ServiceRow; testing: boolean }) {
  const t = useT();
  const f = useFormat();
  const name = t(service.label);
  const test = service.lastTest;
  if (testing) {
    return <Banner tone="info" icon="loader-circle" title={t('admin.services.banner.testing')} />;
  }
  const state = serviceState(service);
  if (state === 'off') {
    return (
      <Banner tone="neutral" icon="power" title={t('admin.services.banner.off', { service: name })}>
        {test &&
          t(test.ok ? 'admin.services.banner.offPassed' : 'admin.services.banner.offFailed', {
            date: f.dateTime(test.at),
          })}
      </Banner>
    );
  }
  if (!test) {
    return (
      <Banner tone="info" icon="circle-help" title={t('admin.services.banner.untested')}>
        {t('admin.services.banner.untestedBody')}
      </Banner>
    );
  }
  const date = f.dateTime(test.at);
  if (test.ok) {
    return <Banner tone="success" title={t('admin.services.banner.passed', { date })} />;
  }
  return (
    <Banner tone="error" title={t('admin.services.banner.failed', { date })}>
      {test.reason && (
        <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
          <span>{t('admin.services.banner.failedBody', { service: name })}</span>
          <span translate="no" style={{ ...monoText, overflowWrap: 'anywhere' }}>
            {test.reason}
          </span>
        </span>
      )}
    </Banner>
  );
}
