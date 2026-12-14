import { createI18n } from '@buffcore/i18n';
import { expect, it } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';
import { baseName, brandFrom } from './BrandApproval.tsx';

it.each(['en', 'es'])(
  '%s: names a starter, and never shows a raw key for a look of its own',
  (l) => {
    const t = createI18n({ catalogs: [studioCatalog], locale: l }).forLocale(l);
    expect(baseName('neutral', t)).toBe(t('studio.loop.brand.base.neutral'));
    expect(brandFrom('neutral', t)).toContain(t('studio.loop.brand.base.neutral'));
    expect(baseName('humanize-dawn', t)).toBeUndefined();
    expect(brandFrom('humanize-dawn', t)).toBe('');
  },
);
