import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import type { NotificationKindDef, NotificationText } from './index.ts';

describe('notification kinds public type', () => {
  it('accepts separate channel renderers through the existing server export', () => {
    const kind = {
      to: ['member'],
      channels: ['push', 'in-app'],
      text: {
        push: (_data: never, t) => ({ title: t('test.title'), body: t('test.push') }),
        inApp: (_data: never, t) => ({ title: t('test.title'), body: t('test.inApp') }),
      },
    } satisfies NotificationKindDef;
    const t = createI18n({
      locale: 'en',
      catalogs: [
        {
          en: {
            'test.title': 'Report',
            'test.push': 'A report is ready.',
            'test.inApp': 'Practice details.',
          },
        },
      ],
    }).forLocale('en');
    expect(kind.text.push(undefined as never, t).body).toBe('A report is ready.');
    expect(kind.text.inApp(undefined as never, t).body).toBe('Practice details.');
  });

  it('keeps a single renderer compatible with existing products', () => {
    const render = (): NotificationText => ({ title: 'Report', body: 'Ready' });
    const kind = {
      to: ['member'],
      channels: ['push', 'in-app'],
      text: render,
    } satisfies NotificationKindDef;
    expect(kind.text()).toEqual({ title: 'Report', body: 'Ready' });
  });
});
