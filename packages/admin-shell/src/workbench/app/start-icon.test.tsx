import { workbenchApi } from '@buffcore/contracts/workbench';
import { themes } from '@buffcore/tokens';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StudioRoot } from './mount.tsx';
import { loopApi, loopFacts } from './test/loop-fixture.tsx';

const placeholder = 'A placeholder icon with the letter L';
const image = 'The app icon';
const ask = 'Make a 1024x1024 PNG app icon at design/app-icon.png from our brand colour and name';
const endpoint = '/api/brand/icon';

afterEach(() => vi.unstubAllGlobals());

it('uses the approved custom colour and sends the icon request to the Brand chat', async () => {
  window.history.replaceState(null, '', '#/brand');
  const state = loopFacts();
  if (!state.plan?.brand?.signatures[0]) throw new Error('Missing brand signature');
  state.plan.brand.signatures[0].fingerprint = `soft:${'1'.repeat(64)}`;
  state.plan.theme = 'soft';
  state.plan.themeColors = { 'brand-solid': '#226644' };
  const api = loopApi(state);
  render(<StudioRoot token="local" fetch={api.fetch as typeof globalThis.fetch} locale="en" />);
  const icon = await screen.findByRole('img', { name: placeholder });
  expect(icon.style.background).toBe('rgb(34, 102, 68)');
  fireEvent.click(screen.getByRole('button', { name: 'Ask the agent' }));
  await waitFor(() => expect(api.chats.get('chat-0')?.messages[0]?.text).toBe(ask));
  expect(api.chats.get('chat-0')).toMatchObject({ page: 'brand', work: 'design' });
  expect(api.fetch.mock.calls.some(([path]) => path === endpoint)).toBe(false);
});

it('uses the picked direction before approval, with the first direction as the fallback', async () => {
  window.history.replaceState(null, '', '#/brand');
  const state = loopFacts();
  if (!state.plan) throw new Error('Missing fixture plan');
  state.plan.brand = null;
  const api = loopApi(state);
  render(<StudioRoot token="local" fetch={api.fetch as typeof globalThis.fetch} locale="en" />);
  const expected = (color: string) => {
    const sample = document.createElement('span');
    sample.style.background = color;
    return sample.style.background;
  };
  const icon = () => screen.getByRole('img', { name: placeholder });
  await screen.findByRole('img', { name: placeholder });
  expect(icon().style.background).toBe(expected(themes.clear.color.light['brand-solid']));
  const warm = screen.getByRole('heading', { name: 'Warm' }).closest('section');
  const pick = warm?.querySelector('button');
  if (!pick) throw new Error('Missing direction button');
  fireEvent.click(pick);
  expect(icon().style.background).toBe(expected(themes.warm.color.light['brand-solid']));
});

function pngHeader() {
  const bytes = Uint8Array.of(
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    0,
    0,
    0,
    13,
    0x49,
    0x48,
    0x44,
    0x52,
    0,
    0,
    4,
    0,
    0,
    0,
    4,
    0,
  );
  return new File([bytes], 'icon.png', { type: 'image/png' });
}

it('uploads base64, shows a refusal, and only reads authenticated icon bytes on a fingerprint change', async () => {
  window.history.replaceState(null, '', '#/brand');
  const first = 'a'.repeat(64);
  const second = 'b'.repeat(64);
  const state = loopFacts();
  state.appIcon = null;
  const api = loopApi(state);
  const create = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second');
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, {
      createObjectURL: create,
      revokeObjectURL: revoke,
    }),
  );
  const refusal = 'The server could not write the icon.';
  let posts = 0;
  const fetch = vi.fn((path: string, init?: RequestInit) => {
    if (path !== endpoint) return api.fetch(path, init);
    expect(new Headers(init?.headers).get(workbenchApi.tokenHeader)).toBe('local');
    if (init?.method !== 'POST')
      return Promise.resolve(
        new Response('PNG', {
          headers: { 'content-type': 'image/png' },
        }),
      );
    expect(JSON.parse(String(init.body))).toEqual({ data: 'iVBORw0KGgoAAAANSUhEUgAABAAAAAQA' });
    if (posts++ === 0) return Promise.resolve(Response.json({ error: refusal }, { status: 409 }));
    state.appIcon = { fingerprint: first, bytes: 24 };
    return Promise.resolve(Response.json({ ok: true }, { status: 202 }));
  });
  const { unmount } = render(
    <StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} every={25} locale="en" />,
  );
  const reads = () =>
    fetch.mock.calls.filter(([path, init]) => path === endpoint && init?.method !== 'POST');
  const upload = () =>
    fireEvent.change(screen.getByTestId('icon-file'), {
      target: { files: [pngHeader()] },
    });
  await screen.findByRole('img', { name: placeholder });
  expect(reads()).toHaveLength(0);
  upload();
  expect((await screen.findByText(refusal)).closest('section')?.textContent).toContain('App icon');
  expect(reads()).toHaveLength(0);
  upload();
  expect((await screen.findByRole('img', { name: image })).getAttribute('src')).toBe('blob:first');
  expect(screen.queryByText(refusal)).toBeNull();

  const before = api.fetch.mock.calls.length;
  await waitFor(() => expect(api.fetch.mock.calls.length - before).toBeGreaterThanOrEqual(2));
  expect(reads()).toHaveLength(1);
  window.location.hash = '/setup';
  await screen.findByText('Where it runs');
  window.location.hash = '/brand';
  expect((await screen.findByRole('img', { name: image })).getAttribute('src')).toBe('blob:first');
  expect(reads()).toHaveLength(1);
  state.appIcon = { fingerprint: second, bytes: 24 };
  await waitFor(() =>
    expect(screen.getByRole('img', { name: image }).getAttribute('src')).toBe('blob:second'),
  );
  expect(reads()).toHaveLength(2);
  expect(revoke.mock.calls).toEqual([['blob:first']]);
  state.appIcon = null;
  await screen.findByRole('img', { name: placeholder });
  expect(reads()).toHaveLength(2);
  expect(revoke.mock.calls).toEqual([['blob:first'], ['blob:second']]);
  unmount();
});

it('shows neither the picture nor the placeholder sentence while an existing icon is not read', async () => {
  window.history.replaceState(null, '', '#/brand');
  const state = loopFacts();
  state.appIcon = { fingerprint: 'a'.repeat(64), bytes: 24 };
  const api = loopApi(state);
  const read = vi.fn().mockRejectedValue(new Error('No icon response'));
  const fetch = (path: string, init?: RequestInit) =>
    path === endpoint ? read() : api.fetch(path, init);
  render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} locale="en" />);
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  await screen.findByRole('heading', { name: 'App icon' });
  expect(screen.queryByRole('img', { name: placeholder })).toBeNull();
  expect(screen.queryByRole('img', { name: image })).toBeNull();
  expect(screen.queryByText(/A placeholder: add your icon/)).toBeNull();
});

it.each([
  ['a body without an error sentence', () => Response.json({ message: 'boom' }, { status: 500 })],
  ['a body that is not JSON', () => new Response('<html>', { status: 502 })],
])('words an icon upload failed with %s as a failure, never as success', async (_name, answer) => {
  window.history.replaceState(null, '', '#/brand');
  const state = loopFacts();
  state.appIcon = null;
  const api = loopApi(state);
  const fetch = (path: string, init?: RequestInit) =>
    path === endpoint ? Promise.resolve(answer()) : api.fetch(path, init);
  render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} locale="en" />);
  await screen.findByRole('img', { name: placeholder });
  fireEvent.change(screen.getByTestId('icon-file'), { target: { files: [pngHeader()] } });
  expect(await screen.findByText('The app icon could not be uploaded.')).toBeTruthy();
});
