// The admin section's and the app screen's views, as HTML: every word from the catalogs, in English,
// Spanish and en-XA (no plain English left).
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
// The views and their strings straight from their files: the entries also bring the wired screens.
import { FeedbackView as AdminView } from './admin/FeedbackView.tsx';
import adminEn from './admin/i18n/en.ts';
import adminEs from './admin/i18n/es.json' with { type: 'json' };
import { FeedbackView as AppView } from './app/FeedbackView.tsx';
import appEn from './app/i18n/en.ts';
import appEs from './app/i18n/es.json' with { type: 'json' };

const adminStrings = { en: adminEn, es: adminEs };
const appStrings = { en: appEn, es: appEs };

const html = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({
    catalogs: [adminCatalog, adminStrings, appStrings],
    locale,
    pseudo: true,
  });
  return renderToStaticMarkup(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const noop = () => {};
const items = [
  { id: 'a', text: 'Dark mode, please.', sentAt: '2026-10-20T09:00:00.000Z', closedAt: null },
  {
    id: 'b',
    text: 'The export is hard to find.',
    sentAt: '2026-10-19T09:00:00.000Z',
    closedAt: '2026-10-20T10:00:00.000Z',
  },
];
const page = { draft: '', onDraft: noop, onSend: noop, sending: false, onBack: noop };
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ');

describe('the admin section', () => {
  it('lists feedback with its status, a close button on open items, in Spanish too', () => {
    const shown = html(<AdminView items={items} onClose={noop} />);
    expect(shown).toContain('Dark mode, please.');
    expect(shown).toContain('Open');
    expect(shown).toContain('Closed');
    expect(shown).toContain('Close');
    expect(html(<AdminView items={[]} onClose={noop} />, 'es')).toContain(
      'Todavía no hay comentarios.',
    );
  });

  it('shows the state it is given instead of the list, and more on request', () => {
    expect(
      html(<AdminView items={items} onClose={noop} state={<p>Loading it</p>} />),
    ).not.toContain('Dark mode');
    expect(html(<AdminView items={items} onClose={noop} hasMore onMore={noop} />)).toContain(
      'Show more',
    );
  });
});

describe('the app screen', () => {
  it('asks for feedback, and thanks the member once it is sent', () => {
    expect(html(<AppView {...page} />)).toContain('Your feedback');
    expect(html(<AppView {...page} sent />)).toContain('Your feedback reached the team.');
    expect(html(<AppView {...page} error="Something went wrong" />)).toContain(
      'Something went wrong',
    );
    expect(html(<AppView {...page} />, 'es')).toContain('Enviar un comentario');
  });

  it('takes every word from the catalogs: en-XA leaves no plain English', () => {
    const shown = words(
      html(<AppView {...page} />, 'en-XA') + html(<AdminView items={[]} onClose={noop} />, 'en-XA'),
    );
    expect(shown).not.toMatch(/\b[A-Za-z]{3,}\b/);
  });
});
