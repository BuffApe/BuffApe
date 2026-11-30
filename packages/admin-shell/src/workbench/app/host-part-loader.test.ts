import { expect, it } from 'vitest';
import { loadHostPart } from './host-part-loader.ts';

it('requires the one named mount export, with no default-export fallback', async () => {
  const module = await loadHostPart('data:text/javascript,export function mount() {}');
  expect(typeof module.mount).toBe('function');
  for (const body of [
    'export default function mount() {}',
    'export const mount = 1',
    'export const other = true',
  ]) {
    await expect(loadHostPart(`data:text/javascript,${body}`)).rejects.toThrow('must export mount');
  }
});
