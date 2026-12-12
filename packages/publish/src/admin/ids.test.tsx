// @vitest-environment jsdom
// An ID goes into an address only when it is one, encoded: a pasted block's `uploadId` that walks
// out of its path makes no request at all.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { idPath, isId } from './ids.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ID = '0b7c1d9e-1f43-4a39-9d5e-3c1f2a4b5c6d';
const api = { download: vi.fn(async () => new Blob(['x'])) };
vi.mock('@buffcore/admin-shell', async (load) => ({
  ...(await load<object>()),
  useAdmin: () => ({ api }),
}));
const { mediaPath, useMediaSrc } = await import('./media/files.ts');

describe('IDs in addresses', () => {
  it('fills a path only with an ID', () => {
    expect(isId(ID)).toBe(true);
    expect(idPath('/v1/x/:id/file', 'id', ID)).toBe(`/v1/x/${ID}/file`);
    for (const bad of ['../admin/profiles/x', `${ID}/../../admin`, '', 42, undefined])
      expect(idPath('/v1/x/:id/file', 'id', bad)).toBeNull();
    expect(mediaPath('../admin/profiles/u1/export')).toBeNull();
    expect(mediaPath(ID)).toContain(ID);
  });

  it('asks for a picture only by an upload’s ID', async () => {
    const Probe = ({ id }: { id: string }) => {
      useMediaSrc(id);
      return null;
    };
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Probe, { id: '../admin/profiles/u1' })));
    expect(api.download).not.toHaveBeenCalled();
    await act(async () => root.render(createElement(Probe, { id: ID })));
    expect(api.download).toHaveBeenCalledWith(mediaPath(ID));
    act(() => root.unmount());
  });
});
