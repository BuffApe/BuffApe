import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { emailsCatalog, renderEmail } from '../index.ts';
import { accountInvite } from './identity.tsx';

describe('the account invitation email', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const token = 'a'.repeat(64);
  const expiresAt = new Date('2026-11-20T15:30:00.000Z');
  const link = `https://demo.example/accept#${token}`;

  it('carries the product’s link, the token and when it ends, in English', async () => {
    const email = await renderEmail(accountInvite, { token, link, expiresAt }, ctx('en'));
    expect(email.subject).toBe('Your invitation to Demo');
    expect(email.text).toContain(`Accept it here: ${link}`);
    expect(email.text).toContain('Or accept with this invitation token:');
    expect(email.text).toContain(token);
    expect(email.text).toMatch(/Accept before November 20, 2026.*3:30.PM \(UTC\)/);
    expect(email.text).toContain("If you didn't expect it, you can ignore this email.");
  });

  it('has no link line when the product gives none, and reads in Spanish', async () => {
    const email = await renderEmail(accountInvite, { token, link: null, expiresAt }, ctx('es'));
    expect(email.subject).toBe('Tu invitación a Demo');
    expect(email.html).toContain('lang="es"');
    expect(email.text).not.toContain('Acéptala aquí');
    expect(email.text).toContain('O acéptala con este código de invitación:');
    expect(email.text).toContain(token);
    expect(email.text).toMatch(/Acepta antes del 20 de noviembre de 2026.*15:30 \(UTC\)/);
  });
});
