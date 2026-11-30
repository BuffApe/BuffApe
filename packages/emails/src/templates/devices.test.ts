import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { emailsCatalog, renderEmail } from '../index.ts';
import { pinChanged } from './devices.tsx';

describe('the PIN changed email', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const props = { changedAt: '2026-10-12T22:05:00.000Z', timeZone: 'America/New_York' };

  it('says when the PIN changed, in the reader’s language and the account’s time zone', async () => {
    const email = await renderEmail(pinChanged, props, ctx('es'));
    expect(email.subject).toBe('Se cambió tu PIN de Demo');
    expect(email.html).toContain('lang="es"');
    expect(email.text).toMatch(/se cambió el 12 de octubre de 2026.*18:05.*GMT-4/);
    expect(email.text).toContain('Si no lo cambiaste tú, inicia sesión en Demo');
  });

  it('reads the same in English', async () => {
    const email = await renderEmail(pinChanged, props, ctx('en'));
    expect(email.subject).toBe('Your Demo PIN was changed');
    expect(email.text).toMatch(/was changed on October 12, 2026.*6:05.PM EDT/);
    expect(email.text).toContain("If you didn't change it, sign in to Demo and set a new PIN");
  });
});
