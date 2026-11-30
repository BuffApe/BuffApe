import type { PrototypeScenesReply } from '@buffcore/contracts/workbench';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConsolePreview } from '../studio/loop/ConsolePreview.tsx';
import { prototypeScenesRead } from './prototype-scenes.ts';
import { LoopLocale } from './test/loop-fixture.tsx';
import { usePrototypeScenes } from './usePrototypeScenes.ts';

const answer = (key = 'console'): PrototypeScenesReply => ({
  ok: true,
  scenes: [{ key, title: 'Console', surface: 'admin' }],
});
type Read = (signal?: AbortSignal) => Promise<PrototypeScenesReply>;
function Source({
  read,
  tick = 0,
  locale = 'en',
}: {
  read?: Read;
  tick?: number;
  locale?: string;
}) {
  const source = usePrototypeScenes(read);
  return (
    <LoopLocale locale={locale}>
      <span data-tick={tick} data-scenes={JSON.stringify(source.scenes)} />
      <ConsolePreview
        scene={source.scenes.find((scene) => scene.surface === 'admin')?.key ?? ''}
        url="https://console.example.test"
        source={source}
        onRetry={source.retry}
      />
    </LoopLocale>
  );
}

it('reads only on mount and Retry, keeps the answer through state polls and refreshes changed keys', async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(answer('before'))
    .mockResolvedValueOnce(answer('after'));
  const result = render(<Source read={read} />);
  await waitFor(() => expect(document.querySelector('iframe')?.src).toContain('key=before'));
  result.rerender(<Source read={read} tick={1} />);
  result.rerender(<Source read={read} tick={2} />);
  expect(read).toHaveBeenCalledTimes(1);
  const frame = document.querySelector('iframe');
  if (!frame) throw new Error('Missing frame');
  fireEvent.error(frame);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(document.querySelector('iframe')?.src).toContain('key=after'));
  expect(read).toHaveBeenCalledTimes(2);
});

it('aborts an in-flight read on unmount and ignores its late answer', async () => {
  let resolve: (reply: PrototypeScenesReply) => void = () => {};
  const read = vi.fn(
    (_signal?: AbortSignal) =>
      new Promise<PrototypeScenesReply>((done) => {
        resolve = done;
      }),
  );
  const result = render(<Source read={read} />);
  const signal = read.mock.calls[0]?.[0] as AbortSignal | undefined;
  expect(screen.getByRole('status').textContent).toBe('Loading the console preview');
  result.unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => resolve(answer()));
  expect(document.querySelector('iframe')).toBeNull();
});

it('turns a rejected read into an unreachable result and retries it', async () => {
  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error('private failure'))
    .mockResolvedValueOnce(answer());
  render(<Source read={read} />);
  await screen.findByRole('alert');
  expect(screen.getByText(/scene list could not be read/)).toBeTruthy();
  expect(document.querySelector('iframe')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(document.querySelector('iframe')).toBeTruthy());
});

describe.each(['en', 'es'])('%s metadata reasons', (locale) => {
  it('shows the existing access-refused wording for an authenticated GET refusal', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({ error: 'private refusal', right: 'build' }, { status: 403 }),
      );
    const read = prototypeScenesRead(fetch, { 'x-ape-token': 'fixture-token' });
    const result = render(<Source read={read} locale={locale} />);
    await screen.findByText(
      locale === 'en' ? "You don't have access to this." : 'No tienes acceso a esto.',
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
    expect(result.container.textContent).not.toContain('private refusal');
  });

  it.each(['failed', 'timeout'] as const)(
    'explains %s without presenting an empty frame as ready',
    (failure) => {
      render(
        <LoopLocale locale={locale}>
          <ConsolePreview scene="" source={{ pending: false, failure }} onRetry={() => {}} />
        </LoopLocale>,
      );
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.getByRole('button')).toBeTruthy();
      expect(document.querySelector('iframe')).toBeNull();
      expect(screen.getByRole('alert').textContent).not.toContain('studio.');
    },
  );
});

it('maps no file and an empty list to missing, and also supports an older caller with no read action', async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, reason: 'none' })
    .mockResolvedValueOnce({ ok: true, scenes: [] });
  const first = render(<Source read={read} />);
  await screen.findByText('No console scene yet');
  first.unmount();
  const second = render(<Source read={read} />);
  await screen.findByText('No console scene yet');
  second.unmount();
  render(<Source />);
  expect(screen.getByText('No console scene yet')).toBeTruthy();
});

it('uses the injected fetch, studio authentication and the GET reply schema', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json(answer()));
  const read = prototypeScenesRead(fetch, { 'x-ape-token': 'fixture-token' });
  const signal = new AbortController().signal;
  expect(await read(signal)).toEqual(answer());
  expect(fetch).toHaveBeenCalledWith('/api/prototype/scenes', {
    headers: { 'x-ape-token': 'fixture-token' },
    signal,
  });
});

it.each(['http', 'network', 'invalid', 'props'])(
  'keeps a %s failure private and typed',
  async (failure) => {
    const fetch = vi.fn().mockResolvedValue(Response.json(answer()));
    if (failure === 'http')
      fetch.mockResolvedValue(Response.json({ error: 'private' }, { status: 500 }));
    if (failure === 'network') fetch.mockRejectedValue(new Error('private'));
    if (failure === 'invalid') fetch.mockResolvedValue(Response.json({ ok: true, scenes: 'bad' }));
    if (failure === 'props')
      fetch.mockResolvedValue(
        Response.json({
          ok: true,
          scenes: [
            { key: 'console', title: 'Console', surface: 'admin', props: { private: true } },
          ],
        }),
      );
    expect(await prototypeScenesRead(fetch, {})()).toEqual({ ok: false, reason: 'failed' });
  },
);
