import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import { PrototypePage } from './PrototypePage.tsx';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['en', 'es'])('%s: omits the change eyebrow when no change is selected', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const sample = structuredClone(studioSample);
  sample.proto.change = { ...sample.proto.change, id: '', name: '' };
  const page = render(
    <I18nProvider translator={translator}>
      <PrototypePage sample={sample} moment="proto-v1" />
    </I18nProvider>,
  );
  expect(screen.queryByText('·', { exact: true })).toBeNull();
  expect(screen.queryByRole('navigation')).toBeNull();

  page.rerender(
    <I18nProvider translator={translator}>
      <PrototypePage sample={studioSample} moment="proto-v1" />
    </I18nProvider>,
  );
  expect(screen.getByRole('navigation').textContent).toBe(
    `${studioSample.proto.change.id} · ${studioSample.proto.change.name}`,
  );
});

it.each(['en', 'es'])(
  '%s: shows the existing loading pattern while the step view is pending',
  (locale) => {
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
    render(
      <I18nProvider translator={translator}>
        <PrototypePage sample={studioSample} />
      </I18nProvider>,
    );
    expect(screen.getByRole('status').textContent).toBe(
      translator.t(locale, 'admin.common.loading'),
    );
  },
);

it('lets the Journeys column fill a phone, keeping the desktop cap as its width changes', () => {
  let width = 390;
  let resized = () => {};
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(read: () => void) {
        resized = read;
      }
      observe() {}
      disconnect() {}
    },
  );
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
  render(
    <I18nProvider translator={translator}>
      <PrototypePage sample={studioSample} moment="proto-v1" />
    </I18nProvider>,
  );
  const column = screen
    .getByRole('heading', { name: 'Journeys' })
    .closest('section')?.parentElement;
  expect(column).toBeTruthy();
  expect(column?.style.maxWidth).toBe('');
  act(() => {
    width = 1280;
    resized();
  });
  expect(column?.style.maxWidth).toBe('18rem');
  act(() => {
    width = 390;
    resized();
  });
  expect(column?.style.maxWidth).toBe('');
});

it("names the journey in the bold token, not the browser's bolder inside semibold text (900)", () => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
  render(
    <I18nProvider translator={translator}>
      <PrototypePage sample={studioSample} moment="proto-v1" />
    </I18nProvider>,
  );
  const name = screen.getAllByText(
    (_, el) => el?.tagName === 'STRONG' && /first note/.test(el.textContent ?? ''),
  )[0];
  expect(name?.style.fontWeight).toBe('var(--weight-bold)');
});
