import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as ts from 'typescript/unstable/ast';
import { API } from 'typescript/unstable/sync';
import { expect } from 'vitest';

// Every producer in the FS1R map, including capture projections and the CLI/error door.
export const builders = [
  'change-merge.ts',
  'change-merge-serial.ts',
  'change-merge-command.ts',
  'change-merge-after.ts',
  'change-merge-failure.ts',
  'change-merge-log.ts',
  'merge-install.ts',
  'merge-check.ts',
  'change-merge-remove.ts',
  'prototype/snapshot-command.ts',
  'prototype/version-commands.ts',
  ...[
    'post-merge',
    'release-fact',
    'prototype-snapshot',
    'prototype-snapshot-session',
    'server',
    'server-options',
    'server-core',
    'server-request',
    'studio-state',
    'studio-slow',
    'places-change',
    'places-change-approval',
    'studio-routes',
    'prototype-main',
    'run-route',
    'merge-route',
    'outside-merge',
    'merge-preview-route',
    'merge-preview',
    'merge-hold',
    'merge-check',
    'autopilot',
    'autopilot-loop',
    'autopilot-merge',
    'snapshot-runners',
    'snapshot-lock',
    'snapshot-refusal',
    'snapshot-progress',
    'snapshot-view',
    'snapshot-diagnostics',
    'snapshot-check-diagnostics',
    'snapshot-diagnostics-command',
    'snapshot-diagnostics-evidence',
    'runner',
    'chat/routes',
    'chat/store',
    'chat/recorded-turn',
    'chat/turn-fact',
  ].map((name) => `ui/${name}.ts`),
]
  .map((name) => `packages/cli/src/commands/${name}`)
  .concat(['packages/contracts/src/modules/workbench-diagnostics.ts']);

type Shape = { keys: string[]; children: Shape[] };
function shapes(node: ts.Node): Shape[] {
  const children: Shape[] = [];
  node.forEachChild((child) => {
    children.push(...shapes(child));
  });
  const entries = ts.isObjectLiteralExpression(node)
    ? node.properties
    : ts.isTypeLiteralNode(node) || ts.isInterfaceDeclaration(node)
      ? node.members
      : undefined;
  if (!entries) return children;
  return [
    {
      keys: entries
        .map((entry) =>
          ts.isSpreadAssignment(entry)
            ? `...${entry.expression.getText()}`
            : 'name' in entry
              ? (entry.name?.getText() ?? '(signature)')
              : '(signature)',
        )
        .sort(),
      children,
    },
  ];
}
/** Closed, recursive object/type key inventory. Values and line numbers never form the allow-list. */
export function builderKeys(root: string) {
  const api = new API({ cwd: root });
  try {
    const config = resolve(root, 'packages/cli/tsconfig.json');
    const snapshot = api.updateSnapshot({
      openProjects: [config],
      openFiles: builders.map((file) => resolve(root, file)),
    });
    return Object.fromEntries(
      builders.map((file) => {
        const absolute = resolve(root, file);
        const node = snapshot.getDefaultProjectForFile(absolute)?.program.getSourceFile(absolute);
        if (!node) throw new Error(`Uninventoried builder: ${file}`);
        return [file, shapes(node)];
      }),
    );
  } finally {
    api.close();
  }
}
/** Runtime transport shape: arrays retain every distinct complete element shape. */
export function transportKeys(value: unknown): unknown {
  if (Array.isArray(value))
    return [...new Set(value.map((entry) => JSON.stringify(transportKeys(entry))))]
      .sort()
      .map((entry) => JSON.parse(entry));
  if (!value || typeof value !== 'object') return null;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => [key, transportKeys(entry)]),
  );
}

export function assertTransportKeys(name: string, value: unknown) {
  const file = new URL('./snapshot-transport-keys.json', import.meta.url);
  const allowed = JSON.parse(readFileSync(file, 'utf8'));
  const keys = transportKeys(value);
  expect(keys, name).toEqual(allowed[name]);
}
