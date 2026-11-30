import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { PlanPage } from '../loop/PlanPage.tsx';
import { AgentPanel } from './AgentPanel.tsx';
import type { PanelMessage } from './panelLines.ts';

const path = 'C:/products/idea notes';
const snippet = JSON.stringify({ permissions: { additionalDirectories: [path] } }, null, 2);
const notice = (sibling = true): PanelMessage => ({
  from: 'system',
  text: '',
  agent: 'Claude Code',
  permission: {
    path,
    setting: 'permissions.additionalDirectories',
    file: '.claude/settings.local.json',
  },
  ...(sibling ? { detail: snippet } : {}),
});
const panel = (messages = [notice()], locale = 'en') => {
  const onRetry = vi.fn();
  const onSkip = vi.fn();
  const view = render(
    <LoopLocale locale={locale}>
      <AgentPanel
        where=""
        agent={{ name: 'Claude Code', about: '', messages, turn: { onRetry, onSkip } }}
      />
    </LoopLocale>,
  );
  return { ...view, onRetry, onSkip };
};

afterEach(() => vi.unstubAllGlobals());

it.each(['en', 'es'])('copies exactly one sibling snippet and confirms in %s', async (locale) => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const { container, onRetry, onSkip } = panel([notice()], locale);
  expect(container.querySelector('pre')?.textContent).toBe(snippet);
  expect(
    screen.getByText(
      locale === 'en'
        ? 'This lets Claude Code read and change files in that folder.'
        : 'Esto permite a Claude Code leer y cambiar archivos en esa carpeta.',
    ),
  ).toBeTruthy();
  expect(screen.getByText(locale === 'en' ? /git-ignored/ : /ignorado por git/)).toBeTruthy();
  const copy = screen.getByRole('button', {
    name: locale === 'en' ? 'Copy snippet' : 'Copiar fragmento',
  });
  const retry = screen.getByRole('button', {
    name: locale === 'en' ? 'Try again' : 'Volver a intentar',
  });
  const skip = screen.getByRole('button', {
    name: locale === 'en' ? 'Continue without it' : 'Continuar sin ello',
  });
  for (const button of [copy, retry, skip]) {
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.tabIndex).toBe(0);
    expect(button.style.minBlockSize).toBe('var(--control-lg)');
  }
  fireEvent.click(copy);
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe(
      locale === 'en' ? 'Snippet copied.' : 'Fragmento copiado.',
    ),
  );
  expect(writeText).toHaveBeenCalledExactlyOnceWith(snippet);
  fireEvent.click(retry);
  fireEvent.click(skip);
  expect(onRetry).toHaveBeenCalledOnce();
  expect(onSkip).toHaveBeenCalledOnce();
});

it('keeps the old card for unverified paths and old chats', () => {
  const { container } = panel([notice(false), notice()]);
  expect(container.querySelector('pre')?.textContent).toBe(snippet);
  expect(screen.getByRole('button', { name: 'Go on without it' })).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Copy snippet' })).toHaveLength(1);
  expect(screen.getAllByText(/read and change files/)).toHaveLength(1);
});

it('shows the snippet once per folder in a chat, retaining the later refusal line', () => {
  const { container } = panel([notice(), { from: 'agent', text: 'Another attempt.' }, notice()]);
  expect(container.querySelectorAll('pre')).toHaveLength(1);
  expect(screen.getAllByText(/The studio doesn’t grant that/)).toHaveLength(2);
  expect(screen.getAllByRole('button', { name: 'Copy snippet' })).toHaveLength(1);
});

it('does not claim a copy succeeded when the clipboard refuses', async () => {
  vi.stubGlobal('navigator', {
    clipboard: { writeText: vi.fn().mockRejectedValue(new Error('refused')) },
  });
  panel();
  fireEvent.click(screen.getByRole('button', { name: 'Copy snippet' }));
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe(
      'Couldn’t copy. Select and copy the snippet.',
    ),
  );
});

it('clears copied feedback when another chat supplies a different snippet', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const view = panel();
  fireEvent.click(screen.getByRole('button', { name: 'Copy snippet' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Snippet copied.'));
  const nextPath = 'C:/products/journey notes';
  const nextSnippet = JSON.stringify(
    { permissions: { additionalDirectories: [nextPath] } },
    null,
    2,
  );
  const nextNotice = notice();
  nextNotice.detail = nextSnippet;
  if (nextNotice.permission) nextNotice.permission.path = nextPath;
  view.rerender(
    <LoopLocale>
      <AgentPanel
        where=""
        agent={{
          name: 'Claude Code',
          about: '',
          messages: [nextNotice],
          turn: { onRetry: vi.fn(), onSkip: vi.fn() },
        }}
      />
    </LoopLocale>,
  );
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Copy snippet' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Snippet copied.'));
  expect(writeText).toHaveBeenLastCalledWith(nextSnippet);
});

it.each(['en', 'es'])(
  'offers one sibling-folder example in the first Plan empty state in %s',
  (locale) => {
    render(
      <LoopLocale locale={locale}>
        <PlanPage
          sample={{ product: { agent: { name: 'Claude Code' } }, milestones: [], extensions: [] }}
        />
      </LoopLocale>,
    );
    expect(screen.getByText(/additionalDirectories/).textContent).toContain(
      '{"permissions":{"additionalDirectories":["../<folder>"]}}',
    );
    expect(screen.getByText(/additionalDirectories/).getAttribute('translate')).toBe('no');
    expect(screen.getByText(/additionalDirectories/).closest('p')?.textContent).toContain(
      '.claude/settings.local.json',
    );
  },
);
