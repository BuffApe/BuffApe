import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';
import { settle } from './test/settle.ts';

async function mount(locale = 'en', listChats = true) {
  window.history.replaceState(null, '', '#/brief');
  const state = loopFacts();
  if (state.plan) {
    state.plan.brand = null;
    state.plan.unsaved = [];
  }
  const api = loopApi(state, listChats);
  const ui = render(
    <LoopLocale locale={locale}>
      <StudioApp
        token="test"
        fetch={api.fetch as typeof fetch}
        every={25}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  await screen.findAllByText('Loop product');
  return { ...api, ...ui };
}

function sent(api: ReturnType<typeof loopApi>) {
  return api.fetch.mock.calls
    .filter(([path]) => path.endsWith('/send'))
    .map(([, init]) => JSON.parse(String(init?.body)).text);
}

describe('the loop uses the destination page chat', () => {
  it.each(['en', 'es'])(
    'sends only the rendered button words in %s, before going to the destination',
    async (locale) => {
      const f = await mount(locale);
      const next = await screen.findByRole('button', {
        name: locale === 'en' ? 'Looks right. Make the plan' : 'Est\u00e1 bien. Haz el plan',
      });
      const briefWords = next.textContent;
      fireEvent.click(next);
      await waitFor(() => expect(f.chats.size).toBe(1));
      await waitFor(() => expect([...f.chats.values()][0]?.messages[0]?.text).toBe(briefWords));
      expect([...f.chats.values()][0]).toMatchObject({ page: 'plan', work: 'planning' });
      const brandNext = await screen.findByRole('button', {
        name:
          locale === 'en' ? 'Looks right. On to the brand' : 'Est\u00e1 bien. Pasemos a la marca',
      });
      const planWords = brandNext.textContent;
      fireEvent.click(brandNext);
      await waitFor(() => expect(f.chats.size).toBe(2));
      expect([...f.chats.values()][1]).toMatchObject({ page: 'brand', work: 'design' });
      const choose = await screen.findByRole('button', {
        name: locale === 'en' ? 'Choose for me' : 'Elige por m\u00ed',
      });
      const chooseWords = choose.textContent;
      fireEvent.click(choose);
      await waitFor(() => expect(sent(f)).toEqual([briefWords, planWords, chooseWords]));
      expect(f.chats.size).toBe(2);
      f.unmount();
    },
  );

  it('shares chat creation across double presses and before summaries arrive', async () => {
    const f = await mount('en', false);
    const button = await screen.findByRole('button', { name: 'Looks right. Make the plan' });
    await settle(async () => {
      fireEvent.click(button);
      // The button is busy from the first press, so the second one sends nothing.
      fireEvent.click(button);
    });
    await waitFor(() => expect(sent(f)).toHaveLength(1));
    expect(f.chats.size).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: /Brief$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Looks right. Make the plan' }));
    await waitFor(() => expect(sent(f)).toHaveLength(2));
    expect(f.chats.size).toBe(1);
    f.unmount();
  });

  it.each([
    ['Start the build', 'work', 'coding'],
    ['Start a change from this version', 'plan', 'planning'],
  ])(
    '%s sends the approved change to its chat and shows it in the panel',
    async (label, page, work) => {
      const f = await mount();
      fireEvent.click(screen.getByRole('button', { name: /Prototype/ }));
      fireEvent.click(screen.getByRole('button', { name: label }));
      await waitFor(() =>
        expect([...f.chats.values()][0]).toMatchObject({ page, work, change: 'C-001' }),
      );
      await waitFor(() =>
        expect(
          within(screen.getByRole('complementary', { name: 'Your agent' })).getByText(label),
        ).toBeTruthy(),
      );
      expect(sent(f)).toEqual([label]);
      f.unmount();
    },
  );

  it('takes the journey to Prototype without sending chat, then continues through Structure planning', async () => {
    const f = await mount();
    fireEvent.click(screen.getByRole('button', { name: /Journeys/ }));
    const label = 'Looks right. Plan the structure';
    const play = screen.getAllByRole('button', { name: 'Play it' })[1];
    if (!play) throw new Error('Missing alternate journey');
    fireEvent.click(play);
    expect(await screen.findByRole('region', { name: 'Versions and approval' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Journey' })).toBeNull();
    expect(f.chats.size).toBe(0);
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next step' })).toBeNull();
    expect(screen.queryByText(/Step 1 of 0/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Journeys/ }));
    fireEvent.click(await screen.findByRole('button', { name: label }));
    await waitFor(() => expect(sent(f)).toEqual([label]));
    expect([...f.chats.values()][0]).toMatchObject({ page: 'structure', work: 'planning' });
    f.unmount();
  });
});
