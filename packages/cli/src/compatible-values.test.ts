import { describe, expect, it } from 'vitest';
import { dataManifest, type ManifestData } from './commands/compatible-data.ts';
import { checkAvailable, LiveValueRequired } from './commands/compatible-values.ts';

function entry<T>(value: NonNullable<ManifestData['contributes']>[number]): T {
  const manifest = dataManifest({
    key: 'box',
    description: 'Contributes box values.',
    contributes: [{ to: 'inspect.values', entries: { 'box.value': value } }],
  });
  const contribution = manifest.contributes?.[0];
  if (!contribution || !('entries' in contribution)) throw new Error('Missing test contribution');
  return contribution.entries['box.value'] as T;
}

describe('restored live values retain their declared paths', () => {
  it('keeps distinct callbacks, including callbacks a validator catches', () => {
    const value = entry<{ first(): void; second(): void }>({
      first: { $compatibleFunction: true },
      second: { $compatibleFunction: true },
    });
    const result = checkAvailable(() => {
      for (const callback of [value.first, value.first, value.second]) {
        try {
          callback();
        } catch {}
      }
    });
    expect(result.error).toBeUndefined();
    expect(result.live).toEqual(
      ['first', 'second'].map((field) => ({
        package: 'box',
        registry: 'inspect.values',
        entry: 'box.value',
        path: ['contributes', 0, 'entries', 'box.value'],
        field,
      })),
    );
  });

  it.each([
    (value: object) => Object.keys(value),
    (value: object) => Object.getPrototypeOf(value),
    (value: object) => Object.getOwnPropertyDescriptor(value, 'unknown'),
    (value: object) => Reflect.get(value, 'unknown'),
    (value: object) => Reflect.has(value, 'unknown'),
    (value: object) => (value as { safeParse(): void }).safeParse(),
  ])('names the source schema field when an inspection cannot read it', (inspect) => {
    const value = entry<{ schema: object }>({ schema: { $compatibleSchema: true } });
    const result = checkAvailable(() => inspect(value.schema));
    expect(result.error).toBeInstanceOf(LiveValueRequired);
    expect(result.live).toEqual([
      {
        package: 'box',
        registry: 'inspect.values',
        entry: 'box.value',
        path: ['contributes', 0, 'entries', 'box.value', 'schema'],
        field: 'safeParse',
      },
    ]);
  });

  it('restores the outer collector after a nested check fails', () => {
    const value = entry<{ outer(): void; inner(): void }>({
      outer: { $compatibleFunction: true },
      inner: { $compatibleFunction: true },
    });
    const result = checkAvailable(() => {
      const nested = checkAvailable(value.inner);
      expect(nested.live.map(({ field }) => field)).toEqual(['inner']);
      value.outer();
    });
    expect(result.live.map(({ field }) => field)).toEqual(['outer']);
    expect(checkAvailable(() => typeof value.outer).live).toEqual([]);
  });

  it('keeps the registry entry when a nested value also has an entries field', () => {
    const value = entry<{ entries: { nested(): void } }>({
      entries: { nested: { $compatibleFunction: true } },
    });
    const result = checkAvailable(value.entries.nested);
    expect(result.live[0]).toMatchObject({
      registry: 'inspect.values',
      entry: 'box.value',
      path: ['contributes', 0, 'entries', 'box.value', 'entries'],
      field: 'nested',
    });
  });
});
