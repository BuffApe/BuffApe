import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { emailsCatalog, renderEmail } from '../index.ts';
import { errorAlert } from './errors.tsx';

describe('the error alert email', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const props = {
    title: 'TypeError: cannot read properties of undefined',
    where: 'GET /v1/tasks',
    link: 'https://admin.demo.example/errors/e1',
  };

  it('names a new error, where it happened, how often and its link', async () => {
    const email = await renderEmail(
      errorAlert,
      { ...props, count: 3, regressed: false },
      ctx('en'),
    );
    expect(email.subject).toBe('New error in Demo');
    expect(email.text).toContain('A new kind of error happened:');
    expect(email.text).toContain(props.title);
    expect(email.text).toContain('Where: GET /v1/tasks. Seen 3 times.');
    expect(email.text).toContain(`Open it in the admin console: ${props.link}`);
  });

  it('says when a resolved error came back', async () => {
    const email = await renderEmail(errorAlert, { ...props, count: 1, regressed: true }, ctx('en'));
    expect(email.subject).toBe('An error came back in Demo');
    expect(email.text).toContain('An error you resolved happened again:');
    expect(email.text).toContain('Seen 1 time.');
  });
});
