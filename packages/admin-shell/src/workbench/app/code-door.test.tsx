import { workbenchApi } from '@buffcore/contracts/workbench';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioRoot } from './mount.tsx';

const refused = { error: 'Open the address.', reason: 'local-token' };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

function api(
  reply: () => Promise<Response> = async () =>
    new Response('{"reason":"code-refused"}', { status: 403 }),
) {
  return vi.fn(async (path: string, _init?: RequestInit) =>
    path === workbenchApi.code ? reply() : new Response(JSON.stringify(refused), { status: 403 }),
  );
}

async function field(fetch = api(), local = false) {
  const studio = <StudioRoot token="old" fetch={fetch as typeof globalThis.fetch} />;
  render(
    local ? (
      <div id="root" data-local-studio>
        {studio}
      </div>
    ) : (
      studio
    ),
  );
  return {
    fetch,
    input: await screen.findByLabelText('Type the code pnpm ape ui printed in your terminal'),
  };
}

describe('an old tab returns through the approved code door', () => {
  it('offers the field only for the explicit local token refusal', async () => {
    const { input } = await field();
    expect(input).toBeTruthy();
    expect(screen.getByText(/usually because pnpm ape ui restarted/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it.each([
    [403, { error: 'No right.', reason: 'rights' }],
    [403, { error: 'No right.' }],
    [403, { error: 'Wrong Host.' }],
    [401, { error: 'Sign in.' }],
  ])(
    'does not offer a code for a hosted, host or rights refusal (%s, %j)',
    async (status, body) => {
      const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
      render(<StudioRoot token="old" fetch={fetch as typeof globalThis.fetch} />);
      await screen.findByText(status === 403 ? /no longer accepts this tab/ : /isn't answering/);
      expect(screen.queryByRole('textbox')).toBeNull();
    },
  );

  it('keeps the code after each refusal and refocuses its described error, including a second attempt', async () => {
    const { fetch, input } = await field();
    fireEvent.change(input, { target: { value: 'bad-code' } });
    const button = screen.getByRole('button', { name: 'Continue' });
    for (let i = 0; i < 2; i++) {
      button.focus();
      fireEvent.click(button);
      await waitFor(() => expect(document.activeElement).toBe(input));
      expect((input as HTMLInputElement).value).toBe('bad-code');
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(
        document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent,
      ).toMatch(/mistyped, used or expired/);
    }
    const sends = fetch.mock.calls.filter(([path]) => path === workbenchApi.code);
    expect(sends).toHaveLength(2);
    expect(sends[0]?.[1]).toEqual({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"code":"bad-code"}',
    });
  });

  it('replaces the page by the printed-address path, preserving its hash with no browser storage', async () => {
    const replace = vi.fn();
    vi.stubGlobal('location', { replace, hash: '#/prototype' });
    const storage = [vi.spyOn(Storage.prototype, 'setItem'), vi.spyOn(document, 'cookie', 'set')];
    const fetch = api(async () => new Response('{"token":"new-token"}'));
    const { input } = await field(fetch);
    fireEvent.change(input, { target: { value: 'abc-def' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/?token=new-token#/prototype'));
    for (const spy of storage) expect(spy).not.toHaveBeenCalled();
  });

  it('does not send twice while an exchange is pending and refocuses after a network failure', async () => {
    let reject: (reason: Error) => void = () => {};
    const fetch = api(
      () =>
        new Promise((_resolve, failed) => {
          reject = failed;
        }),
    );
    const { input } = await field(fetch);
    const button = screen.getByRole('button', { name: 'Continue' });
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    expect(fetch.mock.calls.filter(([path]) => path === workbenchApi.code)).toHaveLength(1);
    await act(async () => reject(new Error('offline')));
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(screen.getByText(/That code doesn't work/)).toBeTruthy();
  });

  it('remembers a local recovery in this tab and returns without a URL token', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload, hash: '#/brand' });
    const { input } = await field(
      api(async () => new Response('{"token":"new-token"}')),
      true,
    );
    fireEvent.change(input, { target: { value: 'abc-def' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(sessionStorage.getItem('ape.studio.token')).toBe('new-token');
    expect(localStorage.getItem('ape.studio.token')).toBeNull();
  });

  it('keeps the ordinary admission path usable when tab storage is disabled', async () => {
    const replace = vi.fn();
    vi.stubGlobal('location', { replace, hash: '#/brand' });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage disabled', 'SecurityError');
    });
    const { input } = await field(
      api(async () => new Response('{"token":"new-token"}')),
      true,
    );
    fireEvent.change(input, { target: { value: 'abc-def' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/?token=new-token#/brand'));
  });
});
