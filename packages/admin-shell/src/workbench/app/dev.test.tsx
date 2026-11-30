import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { workbenchCatalog } from '../catalog.ts';
import { AppScene, AppUrl } from '../studio/frame/RealApp.tsx';
import { studioCatalog } from '../studio/i18n/index.ts';
import { DevServerPage } from '../studio/run/DevServerPage.tsx';
import { devProps } from './run.ts';

const facts: StudioState = {
  product: { name: 'Example', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: 'http://localhost:7802', admin: '', api: '' },
  runs: {},
  seeds: ['minimal'],
};
function locale(children: React.ReactNode, language = 'en') {
  const translator = createI18n({
    catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
    locale: language,
  });
  return <I18nProvider translator={translator}>{children}</I18nProvider>;
}
function draw(stack: StudioState['stack'], language = 'en', runs = facts.runs) {
  const onStack = vi.fn();
  const onRun = vi.fn();
  const result = render(
    locale(
      <DevServerPage dev={devProps({ ...facts, stack, runs })} onStack={onStack} onRun={onRun} />,
      language,
    ),
  );
  return { ...result, onStack, onRun };
}

describe('U5 dev status', () => {
  it('names earlier servers, enables Stop, and shows individual answering ports', () => {
    const { onStack } = draw({
      ...facts.stack,
      state: 'running',
      earlierStart: true,
      answers: { app: true, admin: false, api: false },
    });
    expect(screen.getByText('Running from an earlier start')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStack).toHaveBeenCalledExactlyOnceWith('stop');
    expect(screen.getAllByText('Stopped')).toHaveLength(2);
  });

  it('says migrations and sample data have not been run from the studio', () => {
    const { onRun } = draw(facts.stack);
    expect(screen.getAllByText('Not run from the studio')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onRun).toHaveBeenCalledWith('migrate');
  });

  it('retains recorded command results', () => {
    draw(facts.stack, 'en', { migrate: { state: 'passed' } });
    expect(screen.getAllByText('Not run from the studio')).toHaveLength(1);
    expect(screen.getByText('Passed')).toBeTruthy();
  });

  it('shows Stopping while the earlier servers are being stopped', () => {
    draw({ ...facts.stack, state: 'stopping', earlierStart: true });
    expect(screen.queryByText('Running from an earlier start')).toBeNull();
    expect(screen.getAllByText('Stopping').length).toBeGreaterThan(0);
  });

  it.each([
    ['up', 'ok', 'Up', 'solid'],
    ['down', 'stuck', 'Down', 'solid'],
    ['unknown', 'unknown', 'Unknown', 'dashed'],
    [undefined, 'unknown', 'Unknown', 'dashed'],
  ] as const)(
    'maps Docker %s to %s without inferring health from HTTP',
    (docker, mapped, label, border) => {
      const stack = { ...facts.stack, state: 'running' as const, docker };
      expect(devProps({ ...facts, stack }).docker).toBe(mapped);
      draw(stack);
      const title = screen.getByText('Docker');
      const panel = title.closest('section');
      expect(panel).toBeTruthy();
      const badge = within(panel as HTMLElement).getByText(label);
      expect(badge.style.border).toContain(border);
      expect(screen.queryByText(/for 40 seconds/)).toBeNull();
    },
  );

  it('shows stopped containers as stopped, not down, while the dev server is stopped', () => {
    const stack = { ...facts.stack, state: 'stopped' as const, docker: 'down' as const };
    expect(devProps({ ...facts, stack }).docker).toBe('stopped');
    draw(stack);
    const panel = screen.getByText('Docker').closest('section');
    const badge = within(panel as HTMLElement).getByText('Containers stopped');
    expect(badge.style.border).toContain('dashed');
    expect(screen.queryByText('Down')).toBeNull();
  });

  it('translates earlier servers and unrecorded commands into Spanish', () => {
    draw({ ...facts.stack, state: 'running', earlierStart: true }, 'es');
    expect(screen.getByText('En ejecución desde un inicio anterior')).toBeTruthy();
    expect(screen.getAllByText('No ejecutado desde el estudio')).toHaveLength(2);
  });
});

describe('U5 preview availability', () => {
  it('shows the existing no-app words and remounts the iframe when the app comes back', () => {
    const preview = (appUrl?: string) =>
      locale(
        <AppUrl url={appUrl}>
          <AppScene scene="home" title="Example" />
        </AppUrl>,
      );
    const { container, rerender } = render(preview());
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.getByText('The app shows here.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    rerender(preview(facts.stack.app));
    const first = container.querySelector('iframe');
    expect(first?.src).toContain('localhost:7802/_scene');
    rerender(preview());
    expect(container.querySelector('iframe')).toBeNull();
    rerender(preview(facts.stack.app));
    expect(container.querySelector('iframe')).not.toBe(first);
    expect(container.querySelector('iframe')?.src).toBe(first?.src);
  });
});
