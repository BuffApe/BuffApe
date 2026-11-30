import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { emailsCatalog, renderEmail } from '../index.ts';
import { passwordChanged, passwordResetCode } from './password.tsx';

describe('the password reset email', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const props = { code: '305918', minutes: 10 };

  it('gives the code in the reader’s language, never in the subject or the preview', async () => {
    const email = await renderEmail(passwordResetCode, props, ctx('es-US'));
    expect(email.subject).toBe('Restablece tu contraseña de Demo');
    expect(email.html).toContain('lang="es-US"');
    expect(email.text).toContain('305918');
    expect(email.text).toContain('Sirve una vez, durante 10 minutos.');
    expect(email.text).toContain('se cierra tu sesión en todos los lugares');
    expect(email.text).toContain('Tu contraseña no cambia.');
    const preview = email.html.match(/data-skip-in-text="true"[^>]*>([^<]*)/)?.[1] ?? '';
    expect(preview).toContain('Sirve una vez');
    expect(`${email.subject} ${preview}`).not.toContain('305918');
  });

  it('reads the same in English', async () => {
    const email = await renderEmail(passwordResetCode, { ...props, minutes: 1 }, ctx('en'));
    expect(email.subject).toBe('Reset your Demo password');
    expect(email.text).toContain('Use this code to choose a new password:');
    expect(email.text).toContain('It works once, for 1 minute.');
    expect(email.text).toContain('A new password signs you out everywhere you are signed in.');
    expect(email.text).toContain("If you didn't ask for it, you can ignore this email.");
  });
});

describe('the password changed email', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });

  it('says the password changed and what to do if it wasn’t them, in their language', async () => {
    const es = await renderEmail(passwordChanged, {}, ctx('es'));
    expect(es.subject).toBe('Se cambió tu contraseña de Demo');
    expect(es.html).toContain('lang="es"');
    expect(es.text).toContain('La contraseña de tu cuenta de Demo se acaba de cambiar.');
    expect(es.text).toContain('primero cambia la contraseña de tu correo');
    expect(es.text).toContain('«¿Olvidaste tu contraseña?»');

    const en = await renderEmail(passwordChanged, {}, ctx('en'));
    expect(en.subject).toBe('Your Demo password was changed');
    expect(en.text).toContain('If it was you, there is nothing to do.');
    expect(en.text).toContain("If it wasn't you, first change your email account's password.");
    expect(en.text).toContain('choose a new Demo password with “Forgot your password?”');
  });
});
