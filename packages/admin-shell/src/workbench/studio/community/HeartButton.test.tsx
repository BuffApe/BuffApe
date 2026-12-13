import type { HeartReply } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';
import { HeartButton } from './HeartButton.tsx';
import { HeartLink, heartWin } from './heart-api.ts';

const ASKING: HeartReply = {
  on: true,
  star: true,
  letter: true,
  dot: false,
  email: 'me@example.test',
  repository: 'https://github.com/example/example',
};

/** A fake studio server: it keeps the heart's state and records each call's body. */
function server(start: Partial<HeartReply> = {}, failLetter = false) {
  let heart = { ...ASKING, ...start };
  const bodies: unknown[] = [];
  const fetch = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.body) {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if (body.action === 'win') heart = { ...heart, dot: true };
      if (body.action === 'opened') heart = { ...heart, dot: false };
      if (body.action === 'star') heart = { ...heart, star: false };
      if (body.action === 'letter') {
        if (failLetter) return new Response('{}', { status: 502 });
        heart = { ...heart, letter: false };
      }
      heart = { ...heart, on: heart.star || heart.letter };
    }
    return Response.json(heart);
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, bodies, calls: fetch };
}

function show(fetch?: typeof globalThis.fetch) {
  return render(
    <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale: 'en' })}>
      <HeartLink.Provider value={fetch ? { token: 't', fetch } : undefined}>
        <HeartButton />
      </HeartLink.Provider>
    </I18nProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe('the heart', () => {
  it('draws and asks nothing without the local studio', () => {
    const { container } = show();
    expect(container.innerHTML).toBe('');
  });

  it('stays hidden when the server says it is off', async () => {
    const fake = server({ on: false });
    const { container } = show(fake.fetch);
    await waitFor(() => expect(fake.calls).toHaveBeenCalled());
    expect(container.querySelector('button')).toBeNull();
  });

  it('opens the repository on Star on GitHub, then the line goes', async () => {
    const fake = server();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Support the studio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Star on GitHub' }));
    expect(open).toHaveBeenCalledWith(ASKING.repository, '_blank', 'noopener,noreferrer');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Star on GitHub' })).toBeNull(),
    );
    expect(fake.bodies).toEqual([{ action: 'star' }]);
  });

  it('subscribes the edited email, reads "Check your email" until closed, then hides for good', async () => {
    const fake = server({ star: false });
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Support the studio' }));
    const field = screen.getByLabelText('Email') as HTMLInputElement;
    expect(field.value).toBe('me@example.test');
    fireEvent.change(field, { target: { value: 'new@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    await screen.findByText('Check your email');
    expect(fake.bodies).toEqual([{ action: 'letter', email: 'new@example.test', locale: 'en' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Support the studio' }));
    expect(screen.queryByRole('button', { name: 'Support the studio' })).toBeNull();
  });

  it('says when the sign-up did not go out, and keeps the line', async () => {
    const fake = server({ star: false }, true);
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Support the studio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    await screen.findByText(/Couldn't send it/);
    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeTruthy();
  });

  it('closes with Already did when the letter was already answered', async () => {
    const fake = server({ letter: false });
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Support the studio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Already did' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Support the studio' })).toBeNull();
  });
  // Last: the first win is once per page, as it is for a person.
  it('shows its dot after the first win, gone once the panel is opened', async () => {
    const fake = server();
    show(fake.fetch);
    await screen.findByRole('button', { name: 'Support the studio' });
    act(() => heartWin());
    const dotted = await screen.findByRole('button', {
      name: 'Support the studio (something new)',
    });
    fireEvent.click(dotted);
    expect(screen.getByRole('dialog', { name: 'Help the studio grow' })).toBeTruthy();
    await waitFor(() => expect(fake.bodies).toEqual([{ action: 'win' }, { action: 'opened' }]));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Support the studio' })).toBeTruthy();
  });
});
