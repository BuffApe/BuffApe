import type { Page } from 'playwright-core';
import { expect, it, vi } from 'vitest';
import { collectLoadedGarbage } from './commands/prototype/loaded-garbage.ts';

function fakePage(send = vi.fn(async () => ({}))) {
  const detach = vi.fn(async () => {});
  const newCDPSession = vi.fn(async () => ({ send, detach }));
  const page = { context: () => ({ newCDPSession }) } as unknown as Page;
  return { page, send, detach, newCDPSession };
}

it('collects the page’s garbage before a full load on Linux, and detaches', async () => {
  const fake = fakePage();
  await collectLoadedGarbage(fake.page, 'linux');
  expect(fake.send).toHaveBeenCalledWith('HeapProfiler.collectGarbage');
  expect(fake.detach).toHaveBeenCalled();
});

it('leaves other systems alone, and never fails a load', async () => {
  const fake = fakePage();
  await collectLoadedGarbage(fake.page, 'win32');
  expect(fake.newCDPSession).not.toHaveBeenCalled();
  const failing = fakePage(vi.fn(async () => Promise.reject(new Error('gone'))));
  await expect(collectLoadedGarbage(failing.page, 'linux')).resolves.toBeUndefined();
  expect(failing.detach).toHaveBeenCalled();
});
