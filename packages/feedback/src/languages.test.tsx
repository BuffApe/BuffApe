// A language beyond English and Spanish reaches the extension's screens through its own loader
// files (`app/i18n/lang/<code>.ts`, `admin/i18n/lang/<code>.ts`), loaded when someone picks it:
// a made-up string in each (empty) Korean one shows on the screen in Korean.
import { createI18n, loadLanguage } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./app/i18n/lang/ko.ts', () => ({ default: { 'feedback.app.title': '지어낸 제목' } }));
vi.mock('./admin/i18n/lang/ko.ts', () => ({
  default: { 'feedback.admin.title': '지어낸 피드백' },
}));

// The views and their strings straight from their files, as `views.test.tsx` reads them: the
// entries (`app/index.ts`, `admin/index.ts`) hand the same loaders to the shells as `languages`.
const { FeedbackView: AppView } = await import('./app/FeedbackView.tsx');
const { FeedbackView: AdminView } = await import('./admin/FeedbackView.tsx');
const { appLanguages } = await import('./app/i18n/lang/index.ts');
const { adminLanguages } = await import('./admin/i18n/lang/index.ts');
const { default: appEn } = await import('./app/i18n/en.ts');
const { default: adminEn } = await import('./admin/i18n/en.ts');
const { default: appEs } = await import('./app/i18n/es.json');
const { default: adminEs } = await import('./admin/i18n/es.json');

const noop = () => {};
const page = { draft: '', onDraft: noop, onSend: noop, sending: false, onBack: noop };

async function shown(ui: React.ReactNode, locale: string) {
  const translator = createI18n({
    catalogs: [
      { en: appEn, es: appEs },
      { en: adminEn, es: adminEs },
    ],
  });
  const sets = [appLanguages, adminLanguages];
  await loadLanguage(translator, locale, sets);
  return renderToStaticMarkup(<I18nProvider translator={translator}>{ui}</I18nProvider>);
}

describe("the extension's screens in a language loaded on demand", () => {
  it('shows the app screen and the console section in that language, English elsewhere', async () => {
    const appScreen = await shown(<AppView {...page} />, 'ko');
    expect(appScreen).toContain('지어낸 제목');
    expect(appScreen).toContain('Your feedback');
    expect(await shown(<AdminView items={[]} onClose={noop} />, 'ko')).toContain('지어낸 피드백');
  });

  it('keeps English and Spanish as they were', async () => {
    expect(await shown(<AppView {...page} />, 'en')).toContain('Send feedback');
    expect(await shown(<AppView {...page} />, 'es')).not.toContain('Send feedback');
  });

  it('gives every language a loader, each its own file', () => {
    const codes = ['fr', 'ja', 'ko', 'pt', 'ru', 'tr', 'zh'];
    expect(Object.keys(appLanguages).sort()).toEqual(codes);
    expect(Object.keys(adminLanguages).sort()).toEqual(codes);
  });
});
