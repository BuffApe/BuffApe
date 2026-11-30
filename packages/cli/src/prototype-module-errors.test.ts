import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { safeLoadFailure, safeLoadLine } from './commands/prototype/load-failure.ts';
import { IMPORT_LIMIT, moduleError } from './commands/prototype/module-errors.ts';
import { ModuleImports } from './commands/prototype/scene-load.ts';
import { clearProducts, product, put } from './test/change-environment-fixture.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  clearProducts();
});

it('finds the shortest observed import chain, ignoring cycles and query variants', () => {
  const graph = new ModuleImports();
  const scene = 'http://localhost/prototype/scenes.ts';
  graph.add(scene, 'long');
  graph.add('long', 'middle');
  graph.add('middle', 'failed');
  graph.add(scene, 'short');
  graph.add('short', 'failed?v=1');
  graph.add('short', scene);
  expect(graph.chain('failed?v=2')).toEqual([scene, 'short', 'failed']);
  expect(graph.chain('unknown')).toEqual([]);
});

it('omits a long chain rather than cutting off its endpoint', () => {
  const graph = new ModuleImports();
  let last = 'http://localhost/prototype/scenes.ts';
  const files = [last];
  for (let index = 0; index < 20; index++) {
    const next = `file-${index}`;
    graph.add(last, next);
    files.push(next);
    last = next;
  }
  expect(files.length).toBeGreaterThan(IMPORT_LIMIT);
  expect(graph.chain(last)).toEqual([]);
});

it('does not invent a chain by merging a raw module with its executable module', () => {
  const graph = new ModuleImports();
  graph.add('http://localhost/prototype/scenes.ts', 'http://localhost/view.ts?raw');
  graph.add('http://localhost/view.ts', 'http://localhost/failed.ts');
  expect(graph.chain('http://localhost/failed.ts')).toEqual([]);
});

it('reads Metro resolve errors and the explicit import stack in scene-to-failure order', () => {
  const result = moduleError(
    JSON.stringify({
      message: 'Wrapper',
      originModulePath: 'src/entity.ts',
      errors: [
        {
          description:
            'Unable to resolve module db\n\nImport stack:\n\n src/entity.ts\n | import "db"\n src/surface.ts\n | import "./entity"\n prototype/scenes.ts\n | import "../src/surface"',
        },
      ],
    }),
    'http://localhost/entry.bundle',
    'HTTP error',
  );
  expect(result.file).toBe('src/entity.ts');
  expect(result.error).toContain('Unable to resolve module db');
  expect(result.imports).toEqual(['prototype/scenes.ts', 'src/surface.ts', 'src/entity.ts']);
});

it.each(['<html>untrusted</html>', '<script>const error = {truncated}</script>'])(
  'does not execute or publish an HTML error body (%s)',
  (body) => {
    expect(moduleError(body, 'http://localhost/module', 'HTTP error')).toEqual({
      file: 'http://localhost/module',
      imports: [],
      error: 'HTTP error',
    });
  },
);

it('redacts the full error before its first line, every source, encodings, and URL credentials', () => {
  const { root } = product();
  put(root, 'src/view.ts', 'export {};');
  vi.stubEnv('F115A_UNIT_SECRET', 'wrapped-secret');
  const failure = safeLoadFailure(root, 'scene', {
    file: join(root, 'src/view.ts'),
    imports: [
      join(root, 'src/wrapped-secret.ts'),
      'https://user:password@localhost:3000/entry.bundle?token=wrapped-secret#private',
    ],
    error: 'Failed wrapped-\nsecret\nSecond error',
  });
  expect(failure).toEqual({
    file: 'src/view.ts',
    imports: [],
    error: 'Failed [redacted]',
  });
  const encoded = safeLoadFailure(root, 'scene', {
    file: 'http://localhost/%252fhome/private/file.ts',
    imports: [],
    error: 'Cannot load file',
  });
  expect(encoded.file).not.toContain('/home/');
  vi.stubEnv('F115A_CROSS_QUERY_SECRET', 'partial?token=private');
  const query = safeLoadFailure(root, 'scene', {
    file: 'http://localhost/partial?token=private',
    imports: [],
    error: 'Cannot load module',
  });
  expect(query.file).not.toContain('partial');
});

it('keeps a resolve error readable when its first line contains paths', () => {
  const { root } = product();
  const failure = safeLoadFailure(root, 'scene', {
    file: 'src/view.ts',
    imports: [],
    error: `Failed to resolve import "@buffcore/db" from "${join(root, 'src/view.ts')}". Does the file exist?`,
  });
  expect(failure.error).toBe(
    'Failed to resolve import "@buffcore/db" from [redacted]. Does the file exist?',
  );
});

it('maps a Vite URL only under its own surface root, never a same-path file elsewhere', () => {
  const { root } = product();
  put(root, 'admin/package.json', '{}');
  put(root, 'admin/src/view.ts', 'export {};');
  put(root, 'src/view.ts', 'export const wrong = true;');
  put(root, 'src/other.ts', 'export const alsoWrong = true;');
  const result = safeLoadFailure(
    root,
    'scene',
    {
      file: 'http://localhost:3000/src/view.ts?token=private#fragment',
      imports: [],
      error: 'Cannot load module',
    },
    { root, urls: { admin: 'http://localhost:3000' } },
  );
  expect(result.file).toBe('admin/src/view.ts');
  const missing = safeLoadFailure(
    root,
    'scene',
    {
      file: 'http://localhost:3000/src/other.ts',
      imports: [],
      error: 'Cannot load module',
    },
    { root, urls: { admin: 'http://localhost:3000' } },
  );
  expect(missing.file).toBe('http://localhost:3000');
});

it.each(['src/view.ts?token=abc123def#hash', 'src/view.ts#hash?token=abc123def'])(
  'removes queries and fragments from file locations (%s)',
  (file) => {
    const { root } = product();
    put(root, 'prototype/scenes.ts', 'export {};');
    put(root, 'src/view.ts', 'export {};');
    const result = safeLoadFailure(root, 'scene', {
      file,
      imports: ['prototype/scenes.ts', file],
      error: 'Cannot load module',
    });
    expect(result.file).toBe('src/view.ts');
    expect(result.imports).toEqual(['prototype/scenes.ts', 'src/view.ts']);
    expect(JSON.stringify(result)).not.toMatch(/abc123def|hash|token=/);
  },
);

it('omits a chain whose endpoint disagrees with the bundler file', () => {
  const { root } = product();
  for (const file of ['prototype/scenes.ts', 'src/other.ts', 'src/view.ts'])
    put(root, file, 'export {};');
  expect(
    safeLoadFailure(root, 'scene', {
      file: 'src/other.ts',
      imports: ['prototype/scenes.ts', 'src/view.ts'],
      error: 'Cannot load module',
    }).imports,
  ).toEqual([]);
});

it('withholds path tokens from unknown file ids instead of inventing a project file', () => {
  const { root } = product();
  put(root, 'sdk.js', 'export {};');
  for (const file of ['s/tok_private_path/sdk.js', '/opt/private/tok_private_path/sdk.js']) {
    const result = safeLoadFailure(root, 'scene', {
      file,
      imports: [],
      error: 'Cannot load module',
    });
    expect(result.file).toBe('[redacted]');
    expect(JSON.stringify(result)).not.toMatch(/tok_private_path|\/opt\/private/);
  }
});

it('reads colored Metro frames relative to the workspace and drops require.context chains', () => {
  const { root } = product();
  put(root, 'pnpm-workspace.yaml', 'packages: [apps/*]');
  const project = join(root, 'apps/product');
  put(project, 'prototype/scenes.ts', 'export {};');
  put(project, 'src/entity.ts', 'export {};');
  const message =
    'Unable to resolve module db\n\n\u001b[1mImport stack:\u001b[22m\n\n\u001b[90m \u001b[39mapps/product/src/entity.ts\n\u001b[90m  |\u001b[39m \u001b[36mimport\u001b[39m \u001b[32m"db"\u001b[39m\n\n apps/product/prototype/scenes.ts\n  | import "../src/entity"\n';
  const read = (text: string) =>
    moduleError(
      JSON.stringify({
        originModulePath: join(project, 'src/entity.ts'),
        message: text,
      }),
      'http://localhost/entry.bundle',
      'HTTP error',
      { root: project },
    );
  expect(safeLoadFailure(project, 'scene', read(message)).imports).toEqual([
    'prototype/scenes.ts',
    'src/entity.ts',
  ]);
  expect(
    read(message.replace('apps/product/src/entity.ts', 'apps/product/src (require.context)'))
      .imports,
  ).toEqual([]);
  expect(read(message.replaceAll('apps/product/', 'apps/unknown/')).imports).toEqual([]);
});

it('keeps bare package and node specifiers in the first error line', () => {
  const { root } = product();
  expect(safeLoadLine(root, 'scene', 'Module "node:fs" and "@buffcore/db" cannot load')).toBe(
    'Module "node:fs" and "@buffcore/db" cannot load',
  );
  expect(
    safeLoadLine(
      root,
      'scene',
      'Module "node:fs?token=private#hash" and "@buffcore/db#private" cannot load',
    ),
  ).toBe('Module "node:fs" and "@buffcore/db" cannot load');
  vi.stubEnv('F115A_PRIVATE_SPECIFIER', '@buffcore/db');
  expect(safeLoadLine(root, 'scene', 'Module "@buffcore/db" cannot load')).not.toContain(
    '@buffcore/db',
  );
  expect(safeLoadLine(root, 'scene', 'Module "@buffcore/db?token=private-value" cannot load')).toBe(
    'Module "[redacted]" cannot load',
  );
});

it('withholds quoted and unquoted paths with several spaces', () => {
  const { root } = product();
  for (const path of ['C:\\Users\\John Q Public\\view.ts', '/home/John Q Public/view.ts']) {
    const error = safeLoadLine(root, 'scene', `Cannot load ${path}`);
    expect(error).toBe('Cannot load [redacted]');
    expect(safeLoadLine(root, 'scene', `Cannot load "${path}" for "node:fs"`)).toBe(
      'Cannot load [redacted] for "node:fs"',
    );
  }
});

it.each([
  [
    'SyntaxError: C:\\Users\\John Q Public\\app\\view.tsx: Unexpected token, expected "," (12:5)',
    'SyntaxError: [redacted]: Unexpected token, expected "," (12:5)',
  ],
  [
    '/home/John Q Public/app/view.ts: Identifier x has already been declared',
    '[redacted]: Identifier x has already been declared',
  ],
  [
    '[plugin:vite:import-analysis] C:\\Users\\John Q Public\\app\\view.tsx: Unexpected token',
    '[plugin:vite:import-analysis] [redacted]: Unexpected token',
  ],
] as const)('keeps the error after an absolute file location (%#)', (error, expected) => {
  const { root } = product();
  const line = safeLoadLine(root, 'scene', error);
  expect(line).toBe(expected);
  expect(line).not.toMatch(/John|Public|Users|\/home\//);
  expect(line).not.toContain('\u0000');
});

it.each(['react-dom/client', 'expo-router/entry', '@scope/name/sub'])(
  'keeps the bare import specifier %s while hiding the importing file',
  (specifier) => {
    const { root } = product();
    const error = `Failed to resolve import "${specifier}" from "C:\\Users\\John Q Public\\app\\view.tsx"`;
    expect(safeLoadLine(root, 'scene', error)).toBe(
      `Failed to resolve import "${specifier}" from [redacted]`,
    );
    vi.stubEnv('F115A_SUBPATH_SECRET', specifier);
    const hidden = safeLoadLine(root, 'scene', error);
    expect(hidden).not.toContain(specifier);
    expect(hidden).not.toMatch(/John|Public|Users/);
    expect(hidden).not.toContain('\u0000');
  },
);

it.each(['C:/Users/jq/app', '/home/jq/app'])(
  'keeps the error after a forward-slash scoped-package path (%s)',
  (home) => {
    const { root } = product();
    expect(
      safeLoadLine(
        root,
        'scene',
        `SyntaxError: ${home}/node_modules/@buffcore/ui/src/button.tsx: Unexpected token (3:1)`,
      ),
    ).toBe('SyntaxError: [redacted]: Unexpected token (3:1)');
  },
);

it.each(['C:\\Users\\jane.doe Smithers', 'C:\\Users\\J.Q Public', '/home/jane.doe Smithers'])(
  'hides an entire dotted folder ending in words after a space (%s)',
  (folder) => {
    const { root } = product();
    expect(safeLoadLine(root, 'scene', `ENOENT: ${folder}`)).toBe('ENOENT: [redacted]');
  },
);
