// A language beyond English and Spanish reaches the emails through its own loader file
// (`lang/<code>.ts`): a made-up string in the (empty) French one shows in a French email.
import { CONSOLE_LANGUAGES, createI18n } from '@buffcore/i18n';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./lang/fr.ts', () => ({
  default: { 'emails.signInCode.subject': '{code} : un sujet inventé pour {product}' },
}));

const { emailsCatalog, renderEmail, signInCode } = await import('./index.ts');

describe('the emails in a language loaded from its own file', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });

  it('shows its string in that language and English for the keys it lacks', async () => {
    const ctx = { t: i18n.forLocale('fr-CA'), locale: 'fr-CA', productName: 'Demo' };
    const email = await renderEmail(signInCode, { code: '481920', minutes: 10 }, ctx);
    expect(email.subject).toBe('481920 : un sujet inventé pour Demo');
    expect(email.text).toContain('10 minutes');
    expect(email.html).toContain('lang="fr-CA"');
  });

  it('keeps Spanish and English as they were, and lists no language with nothing in it', () => {
    expect(i18n.t('es', 'emails.signInCode.subject', { code: '1', product: 'D' })).toBe(
      '1 es tu código de D',
    );
    expect(i18n.t('en', 'emails.signInCode.subject', { code: '1', product: 'D' })).toBe(
      '1 is your D code',
    );
    const nine: readonly string[] = CONSOLE_LANGUAGES;
    expect(Object.keys(emailsCatalog)).toEqual(expect.arrayContaining(['en', 'es', 'fr']));
    for (const [code, messages] of Object.entries(emailsCatalog)) {
      expect(nine, code).toContain(code);
      expect(Object.keys(messages).length, code).toBeGreaterThan(0);
    }
  });

  it('loads every language file, filled or not', async () => {
    for (const code of CONSOLE_LANGUAGES.filter((c) => c !== 'en' && c !== 'es')) {
      const { default: messages } = await import(`./lang/${code}.ts`);
      expect(typeof messages, code).toBe('object');
    }
  });
});
