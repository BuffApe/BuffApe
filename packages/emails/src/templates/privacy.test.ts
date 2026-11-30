import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { emailsCatalog, renderEmail } from '../index.ts';
import { privacyDeletionAsked, privacyDeletionDone, privacyExportReady } from './privacy.tsx';

describe('the privacy emails', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const link = 'https://app.example.test/account/privacy';

  it('say an export is ready, where to download it signed in, and for how long', async () => {
    const en = await renderEmail(privacyExportReady, { link, days: 7 }, ctx('en'));
    expect(en.subject).toBe('Your Demo data is ready to download');
    expect(en.text).toContain(`privacy page, signed in: ${link}`);
    expect(en.text).toContain('It stays there for 7 days.');
    const es = await renderEmail(privacyExportReady, { link, days: 1 }, ctx('es'));
    expect(es.subject).toBe('Tus datos de Demo están listos para descargar');
    expect(es.html).toContain('lang="es"');
    expect(es.text).toContain('Estará ahí durante 1 día.');
  });

  it('say when a deletion will run, in the account’s time zone, and how to cancel it', async () => {
    const holdUntil = new Date('2026-10-19T22:05:00Z');
    const props = { profileName: null, holdUntil, timeZone: 'America/New_York', link };
    const en = await renderEmail(privacyDeletionAsked, props, ctx('en'));
    expect(en.subject).toBe('Your Demo account will be deleted');
    expect(en.text).toContain('delete your account and everything in it');
    expect(en.text).toMatch(/deleted on October 19, 2026.*6:05.PM/);
    expect(en.text).toContain(`Cancel before then from your account's privacy page: ${link}`);

    const es = await renderEmail(privacyDeletionAsked, { ...props, profileName: 'Ana' }, ctx('es'));
    expect(es.subject).toBe('El perfil de Ana en Demo se eliminará');
    expect(es.text).toContain('eliminar el perfil de Ana');
    expect(es.text).toMatch(/Se eliminará el 19 de octubre de 2026.*18:05/);
  });

  it('confirm a deletion, saying what stays', async () => {
    const account = await renderEmail(privacyDeletionDone, { profileName: null }, ctx('en'));
    expect(account.subject).toBe('Your Demo account was deleted');
    expect(account.text).toContain('nothing in them says whose they were');
    const profile = await renderEmail(privacyDeletionDone, { profileName: 'Ana' }, ctx('es'));
    expect(profile.subject).toBe('El perfil de Ana se eliminó de Demo');
    expect(profile.text).toContain('eliminamos el perfil de Ana');
  });
});
