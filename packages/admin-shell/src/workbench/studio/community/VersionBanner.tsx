// A security release's one line under the top bar, on every page (C3), until it is upgraded or put
// off for a week. Its button opens What's new.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { useVersion } from './VersionProvider.tsx';

export function VersionBanner() {
  const t = useT();
  const version = useVersion();
  const news = version?.answer?.news;
  if (!version || !news?.security || news.skipped) return null;
  return (
    <div style={{ padding: 'var(--space-2) var(--space-4)' }}>
      <Banner
        tone="attention"
        icon="shield-check"
        action={
          <Button size="sm" variant="secondary" onClick={version.open}>
            {t('studio.version.home.open')}
          </Button>
        }
      >
        {t('studio.version.home.security', { name: news.product, version: news.latest })}
      </Banner>
    </div>
  );
}
