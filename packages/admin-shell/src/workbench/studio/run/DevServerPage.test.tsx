import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { devProps } from '../../app/run.ts';
import { workbenchCatalog } from '../../catalog.ts';
import { studioCatalog } from '../i18n/index.ts';
import { DevServerPage } from './DevServerPage.tsx';

it.each(['en', 'es'])('%s: separates the dev address only from non-empty how-text', (locale) => {
  const translator = createI18n({
    catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
    locale,
  });
  const address = 'http://localhost:7802';
  const dev = devProps({
    product: { name: 'Example', branch: 'main' },
    agents: { file: null, found: [] },
    stack: { state: 'running', app: address, admin: '', api: '' },
    runs: {},
    seeds: [],
  });
  const view = (how: string) => (
    <I18nProvider translator={translator}>
      <DevServerPage dev={{ ...dev, processes: dev.processes.map((p) => ({ ...p, how })) }} />
    </I18nProvider>
  );
  const ui = render(view(''));
  const row = () => screen.getByRole('link').parentElement?.parentElement;
  const label = translator.forLocale(locale)('studio.later.dev.address', { address });
  expect(screen.getByRole('link').getAttribute('href')).toBe(address);
  expect(row()?.textContent).toBe(label);
  ui.rerender(view('Vite'));
  expect(row()?.textContent).toBe(`Vite · ${label}`);
});

it('Restart stays busy until the stack answers, and a second press sends nothing', async () => {
  const translator = createI18n({
    catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
    locale: 'en',
  });
  const dev = devProps({
    product: { name: 'Example', branch: 'main' },
    agents: { file: null, found: [] },
    stack: { state: 'stopped', app: '', admin: '', api: '' },
    runs: {},
    seeds: [],
  });
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const onStack = vi.fn(() => answered);
  render(
    <I18nProvider translator={translator}>
      <DevServerPage dev={dev} onStack={onStack} />
    </I18nProvider>,
  );
  const start = screen.getByRole('button', {
    name: translator.forLocale('en')('workbench.stack.start'),
  }) as HTMLButtonElement;
  fireEvent.click(start);
  expect(start.getAttribute('aria-busy')).toBe('true');
  fireEvent.click(start);
  expect(onStack).toHaveBeenCalledTimes(1);
  await act(async () => {
    answer();
    await answered;
  });
  expect(start.getAttribute('aria-busy')).toBeNull();
});
