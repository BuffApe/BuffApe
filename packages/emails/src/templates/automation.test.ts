import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { emailsCatalog, renderEmail } from '../index.ts';
import { type SummaryNumbers, weeklySummary } from './automation.tsx';

describe('the weekly summary email', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const numbers: SummaryNumbers = {
    activeUsers: 1234,
    sessions: null,
    reports: 2,
    flags: 1,
    highFlags: 0,
    waiting: 3,
    aiCostMicro: 2_345_678,
    newErrors: 0,
    backups: { ok: 7, failed: 0 },
    drafts: { approved: 4, edited: 1, rejected: 0 },
  };
  const props = {
    from: '2026-06-01',
    to: '2026-06-07',
    numbers,
    pages: { en: ['A steady week.', 'Nothing waits.'] },
    link: 'https://console.example.test/',
  };

  it('gives the page in the reader’s language, then the numbers through Intl', async () => {
    const en = await renderEmail(weeklySummary, props, ctx('en'));
    expect(en.subject).toBe('Your week in Demo: Jun 1, 2026 to Jun 7, 2026');
    expect(en.text).toContain('Here is last week in Demo, Jun 1, 2026 to Jun 7, 2026.');
    expect(en.text).toContain('A steady week.');
    expect(en.text).toContain('Active people: 1,234');
    expect(en.text).toContain('AI cost: $2.35');
    expect(en.text).toContain('AI drafts: 4 approved, 1 edited, 0 rejected');
    expect(en.text).toContain('Open the Overview: https://console.example.test/');
    // Sessions aren't kept here: the line is left out.
    expect(en.text).not.toContain('Live sessions');
  });

  it('sends the numbers alone where no page was written in the reader’s language', async () => {
    const es = await renderEmail(
      weeklySummary,
      { ...props, numbers: { ...numbers, activeUsers: null, sessions: 12 } },
      ctx('es'),
    );
    expect(es.subject).toBe('Tu semana en Demo: del 1 jun 2026 al 7 jun 2026');
    expect(es.text).toContain('Esta semana, solo los números: no se escribió ningún resumen.');
    expect(es.text).not.toContain('A steady week.');
    expect(es.text).not.toContain('Personas activas');
    expect(es.text).toContain('Sesiones en vivo: 12');
  });
});
