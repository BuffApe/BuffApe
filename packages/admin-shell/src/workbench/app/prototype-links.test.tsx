import type { StudioState } from '@buffcore/contracts/workbench';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypePage } from '../studio/loop/PrototypePage.tsx';
import { DevServerPage } from '../studio/run/DevServerPage.tsx';
import { studioActions } from './actions.ts';
import { protoSample } from './prototype.ts';
import { devProps } from './run.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

function running(): StudioState {
  return {
    ...loopFacts(),
    appUrl: 'https://product.example.test/',
    stack: {
      state: 'running',
      app: 'http://localhost:8502',
      admin: 'https://localhost:8501',
      api: 'http://localhost:8500',
    },
  };
}

function expectNewTab(link: HTMLElement, href: string) {
  expect(link.getAttribute('href')).toBe(href);
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  link.focus();
  expect(document.activeElement).toBe(link);
}

describe.each(['en', 'es'])('studio addresses in %s', (locale) => {
  it('links every HTTP(S) address from the dev server state', () => {
    const state = running();
    render(
      <LoopLocale locale={locale}>
        <DevServerPage dev={devProps(state)} />
      </LoopLocale>,
    );
    for (const address of [state.stack.app, state.stack.admin, state.stack.api]) {
      expectNewTab(screen.getByRole('link', { name: address }), address);
    }
  });

  it('leaves non-HTTP addresses and ports as text', () => {
    const state = running();
    state.stack = { ...state.stack, admin: 'javascript:alert(1)', api: 'ftp://api' };
    render(
      <LoopLocale locale={locale}>
        <DevServerPage dev={devProps(state)} />
      </LoopLocale>,
    );
    expectNewTab(screen.getByRole('link', { name: state.stack.app }), state.stack.app);
    for (const address of [state.stack.admin, state.stack.api]) {
      expect(screen.getByText(address)).toBeTruthy();
      expect(screen.queryByRole('link', { name: address })).toBeNull();
    }
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it.each([
    ['https://product.example.test', 'https://product.example.test/prototype'],
    ['https://product.example.test/', 'https://product.example.test/prototype'],
    ['https://product.example.test/base///', 'https://product.example.test/base/prototype'],
    ['https://product.example.test?mode=sample', 'https://product.example.test/prototype'],
    ['https://product.example.test#home', 'https://product.example.test/prototype'],
    [
      'https://product.example.test/base/?mode=sample#home',
      'https://product.example.test/base/prototype',
    ],
  ])('opens the prototype under the app pathname: %s', async (appUrl, expected) => {
    const state = { ...running(), appUrl };
    render(
      <LoopLocale locale={locale}>
        <ServedPrototype state={state} actions={studioActions(vi.fn())} />
      </LoopLocale>,
    );
    await act(async () => {});
    const label = locale === 'en' ? 'Open the prototype' : 'Abrir el prototipo';
    expectNewTab(screen.getByRole('link', { name: label }), expected);
  });

  it.each([{ reviewOnly: true }, { approved: true }, { approvedVersion: 'v1' }])(
    'leaves only the heading when both header actions are absent: %j',
    (flags) => {
      render(
        <LoopLocale locale={locale}>
          <PrototypePage
            sample={protoSample(running(), 'C-001')}
            view={{ version: 'v1', focus: 'patient', data: 'full', step: 0, ...flags }}
          />
        </LoopLocale>,
      );
      const heading = screen.getByRole('heading', {
        name: locale === 'en' ? 'Prototype' : 'Prototipo',
      });
      expect(heading.parentElement?.children).toHaveLength(1);
    },
  );

  it('opens the app prototype and removes the link when the app is unavailable', async () => {
    const state = running();
    const label = locale === 'en' ? 'Open the prototype' : 'Abrir el prototipo';
    const actions = studioActions(vi.fn());
    const draw = () => (
      <LoopLocale locale={locale}>
        <ServedPrototype state={state} actions={actions} />
      </LoopLocale>
    );
    const { rerender } = render(draw());
    await act(async () => {});
    expectNewTab(
      screen.getByRole('link', { name: label }),
      'https://product.example.test/prototype',
    );
    state.appUrl = 'http://product.example.test';
    rerender(draw());
    expectNewTab(
      screen.getByRole('link', { name: label }),
      'http://product.example.test/prototype',
    );
    for (const appUrl of [
      undefined,
      '',
      'javascript:alert(1)',
      'ftp://product',
      '//product',
      'https://',
      'http://[invalid',
      'not a URL',
    ]) {
      state.appUrl = appUrl;
      rerender(draw());
      expect(screen.queryByRole('link', { name: label })).toBeNull();
    }
    state.appUrl = 'https://product.example.test';
    for (const status of ['stopped', 'starting', 'stopping'] as const) {
      state.stack.state = status;
      rerender(draw());
      expect(screen.queryByRole('link', { name: label })).toBeNull();
    }
  });
});
