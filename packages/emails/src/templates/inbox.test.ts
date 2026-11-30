import { createI18n } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { emailsCatalog, renderEmail } from '../index.ts';
import { flagPage, reportReply } from './inbox.tsx';

describe('the page email', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const link = 'https://console.example.test/inbox/safety?item=IN-7KQ2MD';
  const first = { severity: 'high', displayId: 'IN-7KQ2MD', link, minutes: null } as const;

  it('names the flag by its severity and display ID, with the link, in the reader’s language', async () => {
    const en = await renderEmail(flagPage, first, ctx('en'));
    expect(en.subject).toBe('Safety flag IN-7KQ2MD: high severity');
    expect(en.text).toContain('Safety flag IN-7KQ2MD was raised in Demo, with high severity.');
    expect(en.text).toContain(`Open it in the admin console: ${link}`);
    expect(en.text).toContain('This email holds no details on purpose.');

    const es = await renderEmail(flagPage, { ...first, severity: 'medium' }, ctx('es'));
    expect(es.subject).toBe('Aviso de seguridad IN-7KQ2MD: gravedad media');
    expect(es.html).toContain('lang="es"');
    expect(es.text).toContain(
      'Hay un aviso de seguridad nuevo en Demo: IN-7KQ2MD, de gravedad media.',
    );
  });

  it('says on the second page how long it has waited untouched', async () => {
    const again = { ...first, severity: 'low', minutes: 15 } as const;
    const en = await renderEmail(flagPage, again, ctx('en'));
    expect(en.subject).toBe('Still open: safety flag IN-7KQ2MD');
    expect(en.text).toContain('Nobody has opened, assigned or decided it in 15 minutes.');
    const es = await renderEmail(flagPage, { ...again, minutes: 1 }, ctx('es'));
    expect(es.subject).toBe('Sigue abierto: aviso de seguridad IN-7KQ2MD');
    expect(es.text).toContain('Nadie lo ha abierto, asignado ni decidido en 1 minuto.');
  });
});

describe('the reply to a report', () => {
  const i18n = createI18n({ catalogs: [emailsCatalog] });
  const ctx = (locale: string) => ({ t: i18n.forLocale(locale), locale, productName: 'Demo' });
  const text = 'Hola:\n\nGracias por avisarnos.\nUn saludo\n\n\n';

  it('quotes the reply, a paragraph per blank line, to the member who reported', async () => {
    const es = await renderEmail(reportReply, { text, profileName: null }, ctx('es'));
    expect(es.subject).toBe('Respuesta a tu informe en Demo');
    expect(es.text).toContain('Gracias por informarnos de un problema en Demo.');
    expect(es.html.match(/<br\/?>/g)).toHaveLength(1);
    expect(es.text).toContain('Gracias por avisarnos.\nUn saludo');
    expect(es.text).toContain('Si algo más sale mal, vuelve a informarnos desde la app.');
  });

  it('names the profile to the members of its account', async () => {
    const en = await renderEmail(reportReply, { text, profileName: 'Sunny' }, ctx('en'));
    expect(en.subject).toBe('A reply to Sunny’s report in Demo');
    expect(en.text).toContain('Sunny reported a problem in Demo from a shared device.');
  });
});
