import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import {
  accountExists,
  defineEmail,
  emailsCatalog,
  paragraphs,
  renderEmail,
  signInCode,
} from './index.ts';

describe('renderEmail', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });

  it('renders the code email in the reader language, as HTML and text', async () => {
    const ctx = { t: i18n.forLocale('es-US'), locale: 'es-US', productName: 'Demo' };
    const email = await renderEmail(signInCode, { code: '481920', minutes: 10 }, ctx);
    expect(email.subject).toBe('481920 es tu código de Demo');
    expect(email.html).toContain('lang="es-US"');
    expect(email.html).toContain('481920');
    expect(email.text).toContain('Sirve durante 10 minutos.');
  });

  it('tells an address that already has an account to sign in, without a code', async () => {
    const ctx = { t: i18n.forLocale('en'), locale: 'en', productName: 'Demo' };
    const email = await renderEmail(accountExists, {}, ctx);
    expect(email.subject).toBe('You already have a Demo account');
    expect(email.text).toContain('Forgot your password?');
    expect(email.text).not.toMatch(/\d{6}/);
  });

  it('sets the direction for right-to-left languages', async () => {
    const ctx = { t: i18n.forLocale('ar'), locale: 'ar', productName: 'Demo' };
    const email = await renderEmail(signInCode, { code: '1', minutes: 1 }, ctx);
    expect(email.html).toContain('dir="rtl"');
  });

  it('renders a template written without JSX, one paragraph each', async () => {
    const plain = defineEmail<{ link: string }>({
      key: 'test.plain',
      subject: () => 'Plain',
      Body: ({ link }) => paragraphs('First line.', `Open ${link}`),
    });
    const ctx = { t: i18n.forLocale('en'), locale: 'en', productName: 'Demo' };
    const email = await renderEmail(plain, { link: 'https://demo.test/x' }, ctx);
    expect(email.html.match(/<p /g)?.length).toBeGreaterThanOrEqual(2);
    expect(email.text).toContain('Open https://demo.test/x');
  });
});
