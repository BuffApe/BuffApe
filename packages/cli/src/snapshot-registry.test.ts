import { expect, it } from 'vitest';
import type { Imports } from './commands/prototype/snapshot-bundle.ts';
import { registry } from './commands/prototype/snapshot-registry.ts';

const source = `import { lazy } from "react";
export const Near = lazy(() => import("./near.tsx").then((m) => ({ default: m.Near })));
export const Far = lazy(() => import("../../prototype/far.tsx").then((m) => ({ default: m.Far })));
export const Odd = lazy(() => import("/abs/odd.tsx").then((m) => ({ default: m.Odd })));
`;

const edge = (original: string, path: string) =>
  ({ original, path, kind: 'dynamic-import' }) as Imports[number];

it('reads a lazy view from the prototype folder or a parent folder, never another kind of path', async () => {
  const edges = [
    edge('./near.tsx', 'admin/src/prototype/near.tsx'),
    edge('../../prototype/far.tsx', 'prototype/far.tsx'),
    edge('/abs/odd.tsx', 'abs/odd.tsx'),
  ];
  const read = async () => Buffer.from(source);
  const found = await registry('views.ts', edges, { read }, false);
  expect(Object.fromEntries(found?.named ?? [])).toEqual({
    Near: 'admin/src/prototype/near.tsx',
    Far: 'prototype/far.tsx',
  });
  expect([...(found?.lazy ?? [])].sort()).toEqual(['../../prototype/far.tsx', './near.tsx']);
});
