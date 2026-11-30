import { createI18n, formatDateTime } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { emailsCatalog, renderEmail } from '../index.ts';
import { type IncidentWords, incidentDigest, incidentNotice, incidentPush } from './alerts.tsx';

describe('operator alerts', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const FROM = '2026-10-13T14:08:00.000Z';
  const TO = '2026-10-13T14:30:00.000Z';
  const link = 'https://console.example.test/ext/payments';
  const down: IncidentWords = {
    name: 'Payments: Webhooks',
    state: 'down',
    startedAt: FROM,
    recoveredAt: null,
    link,
  };
  const zone = 'America/New_York';
  const notice = (incident: IncidentWords, locale = 'en') => ({ incident, timeZone: zone, locale });

  it('the urgent notice names the line, when it went down in the reader’s zone, and the link', async () => {
    const en = await renderEmail(incidentNotice, notice(down), ctx('en'));
    expect(en.subject).toBe('Demo: Payments: Webhooks is down');
    expect(en.text).toContain(
      `Payments: Webhooks went down at ${formatDateTime('en', FROM, zone)}.`,
    );
    expect(en.text).toContain(`What happened, and what to check: ${link}`);
    expect(en.text).toContain('one more message when it recovers');
    const es = await renderEmail(incidentNotice, notice(down, 'es'), ctx('es'));
    expect(es.subject).toBe('Demo: Payments: Webhooks está caído');
    expect(incidentPush(notice(down), ctx('en').t)).toEqual({
      title: 'Payments: Webhooks is down',
      body: `Since ${formatDateTime('en', FROM, zone)}. Open it to see what to check.`,
      link,
    });
  });

  it('the recovery notice says once that it is healthy again, and when', async () => {
    const back = { ...down, recoveredAt: TO };
    const en = await renderEmail(incidentNotice, notice(back), ctx('en'));
    expect(en.subject).toBe('Demo: Payments: Webhooks is healthy again');
    expect(en.text).toContain(`healthy again since ${formatDateTime('en', TO, zone)}.`);
    expect(incidentPush(notice(back, 'es'), ctx('es').t).title).toBe(
      'Payments: Webhooks vuelve a estar bien',
    );
  });

  it('names BuffCore’s own lines from the catalog, and an unknown one by its ID', async () => {
    const worker = { ...down, name: 'emails.alerts.line.worker', state: 'unknown' as const };
    expect((await renderEmail(incidentNotice, notice(worker), ctx('es'))).subject).toBe(
      'Demo: Proceso de tareas no informa',
    );
    const own = { ...down, name: 'emails.alerts.line.speech' };
    expect(incidentPush(notice(own), ctx('en').t).title).toBe('speech is down');
  });

  it('the digest puts the day in one email: each incident, open or cleared, with its link', async () => {
    const digest = {
      day: '2026-10-12',
      timeZone: 'UTC',
      link: 'https://console.example.test/operations/status',
      incidents: [
        { ...down, recoveredAt: TO },
        { ...down, name: 'Imports', state: 'degraded' as const },
      ],
    };
    const en = await renderEmail(incidentDigest, digest, ctx('en'));
    expect(en.subject).toBe('Demo: 2 incidents on Monday, October 12, 2026');
    expect(en.text).toContain('What went wrong on Monday, October 12, 2026:');
    expect(en.text).toMatch(/Payments: Webhooks: down from .* to .*\. https:\/\/console/);
    expect(en.text).toMatch(/Imports: degraded since .*, not recovered yet\./);
    expect(en.text).toContain(`Everything as it is now: ${digest.link}`);
    const es = await renderEmail(incidentDigest, digest, ctx('es'));
    expect(es.subject).toBe('Demo: 2 incidentes el lunes, 12 de octubre de 2026');
  });
});
