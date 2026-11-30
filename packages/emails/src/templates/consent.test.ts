import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { emailsCatalog, renderEmail } from '../index.ts';
import { consentReceipt } from './consent.tsx';

describe('the consent receipt', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const props = {
    title: 'Consentimiento de los padres',
    profileName: 'Ana Example',
    givenAt: new Date('2026-10-12T22:05:00Z'),
    timeZone: 'America/New_York',
    versionNo: 3,
  };

  it('is written in the language the text was read in, with when, for whom and which version', async () => {
    const email = await renderEmail(consentReceipt, props, ctx('es'));
    expect(email.subject).toBe('Tu comprobante de consentimiento de Demo');
    expect(email.html).toContain('lang="es"');
    expect(email.text).toContain('Confirmamos el consentimiento que diste:');
    expect(email.text).toContain('Consentimiento de los padres');
    expect(email.text).toContain('Para: Ana Example');
    // In the account's time zone, through Intl, with the zone named.
    expect(email.text).toMatch(/Dado el 12 de octubre de 2026.*18:05.*GMT-4/);
    expect(email.text).toContain('Leíste la versión 3 del texto, en español.');
    expect(email.text).toContain('Puedes retirarlo cuando quieras');
  });

  it('reads the same in English, and leaves out the profile for a consent about the account', async () => {
    const email = await renderEmail(consentReceipt, { ...props, profileName: null }, ctx('en'));
    expect(email.subject).toBe('Your consent receipt from Demo');
    expect(email.text).toMatch(/Given on October 12, 2026.*6:05.PM EDT/);
    expect(email.text).toContain('You read version 3 of the text, in English.');
    expect(email.text).not.toContain('For:');
  });
});
