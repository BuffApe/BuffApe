import { createI18n } from '@buffcore/i18n';
import { expect, it } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';

it.each(['en', 'es', 'fr', 'pt', 'ru'])('%s: one skipped product reads in the singular', (l) => {
  const t = createI18n({ catalogs: [studioCatalog], locale: l }).forLocale(l);
  const one = t('studio.looks.partial', { agent: 'Claude Code', studied: 2, total: 3, skipped: 1 });
  const two = t('studio.looks.partial', { agent: 'Claude Code', studied: 1, total: 3, skipped: 2 });
  expect(one).not.toContain('{');
  expect(one).not.toBe(two.replace('2', '1'));
  if (l === 'en') {
    expect(one).toContain('One was closed');
    expect(two).toContain('2 were closed');
  }
});
