import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { levelHarness } from './test/level-harness.tsx';
import { levelServer } from './test/level-server.ts';

const commit = 'b'.repeat(40);
function hostServer(options?: Parameters<typeof levelServer>[0]) {
  const server = levelServer(options);
  const answer = server.calls.getMockImplementation();
  if (!answer) throw new Error('Missing fixture handler');
  server.calls.mockImplementation(async (path, init) => {
    const response = await answer(path, init);
    if (path !== '/api/studio') return response;
    const state = await response.json();
    return Response.json({
      ...state,
      agents: {
        ...state.agents,
        found: [
          { id: 'claude', state: 'ready' },
          { id: 'codex', state: 'ready' },
        ],
      },
      level: { source: 'host', where: '<b>Project console</b>' },
      levelCommit: commit,
    });
  });
  return server;
}

describe.each(['en', 'es'])('%s: host-controlled development level', (locale) => {
  const { t, mount, openSheet, row } = levelHarness(locale);

  it('shows the committed level and commit read-only, naming the host place as plain text', async () => {
    const server = hostServer();
    server.working = 'auto';
    server.committed = 'review';
    mount(server);
    const dialog = await openSheet();
    expect(
      within(dialog).getByText(
        locale === 'en'
          ? 'Change the development level in <b>Project console</b>.'
          : 'Cambia el nivel de desarrollo en <b>Project console</b>.',
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText(commit)).toBeTruthy();
    expect(row(dialog, 'committed')).toBe(t('studio.level.level.review'));
    expect(row(dialog, 'proposed')).toBe(t('studio.level.level.review'));
    const choices = within(dialog).getByRole('group', { name: t('studio.level.choices') });
    for (const button of within(choices).getAllByRole('button')) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(within(dialog).queryByText(t('studio.level.needsSettings'))).toBeNull();
    expect(server.calls.mock.calls.some(([path]) => path === '/api/level')).toBe(false);
  });

  it('leaves agent assignments writable with the settings right', async () => {
    const server = hostServer({ rights: ['settings', 'read:agents'] });
    mount(server);
    await screen.findByRole('button', { name: new RegExp(`^${t('studio.level.choices')}`) });
    // This computer's pages are reached from Settings.
    fireEvent.click(screen.getByRole('button', { name: t('studio.frame.settings') }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: t('studio.frame.page.agents'),
      }),
    );
    const coding = screen.getByRole('combobox', { name: t('studio.loop.role.coding') });
    expect((coding as HTMLSelectElement).disabled).toBe(false);
    fireEvent.change(coding, { target: { value: 'codex' } });
    const call = server.calls.mock.calls.find(([path]) => path === '/api/agents');
    expect(call).toBeTruthy();
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ role: 'coding', agent: 'codex' });
  });

  it('keeps level choices writable without the option', async () => {
    const server = levelServer();
    mount(server);
    const dialog = await openSheet();
    const auto = within(dialog).getByRole('button', { name: t('studio.level.level.auto') });
    expect((auto as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(auto);
    await within(dialog).findByText(t('studio.level.status.saved'));
    expect(server.committed).toBe('auto');
  });
});
