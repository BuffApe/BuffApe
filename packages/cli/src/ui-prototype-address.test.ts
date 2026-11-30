import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  localStudioOrigin,
  studioDevStart,
  studioLaunchOrigin,
} from './commands/ui/prototype-origin.ts';
import type { Start } from './commands/ui/runner.ts';
import { prototypeMetro } from './test/prototype-metro-fixture.ts';

afterEach(() => vi.unstubAllEnvs());

describe('the studio launch address', () => {
  it('leaves an empty Studio origin when a hosted start has no local address', () => {
    const start = vi.fn<Start>(() => new EventEmitter() as ChildProcess);
    studioDevStart(() => undefined, start)(
      { program: 'ape', args: ['dev'], json: false, environment: {} },
      '.',
    );
    expect(start.mock.calls[0]?.[0].environment?.EXPO_PUBLIC_STUDIO_ORIGIN).toBe('');
  });

  it('keeps starting when an app dotenv path is a directory', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'f66-studio-'));
    try {
      const app = join(cwd, 'apps', 'app');
      mkdirSync(join(app, '.env.local'), { recursive: true });
      writeFileSync(join(app, 'package.json'), '{}');
      const start = vi.fn<Start>(() => new EventEmitter() as ChildProcess);
      const origin = localStudioOrigin(49171);
      studioDevStart(() => origin, start)(
        { program: 'ape', args: ['dev'], json: false, environment: {} },
        cwd,
      );
      expect(start.mock.calls[0]?.[0].environment?.EXPO_PUBLIC_STUDIO_ORIGIN).toBe(origin);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('allows Expo to load the Studio origin from the product app dotenv', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'f66-studio-'));
    try {
      const app = join(cwd, 'apps', 'app');
      mkdirSync(app, { recursive: true });
      writeFileSync(join(app, 'package.json'), '{}');
      writeFileSync(
        join(app, '.env.development'),
        'EXPO_PUBLIC_STUDIO_ORIGIN=http://127.0.0.1:9550',
      );
      const start = vi.fn<Start>(() => new EventEmitter() as ChildProcess);
      studioDevStart(() => localStudioOrigin(49171), start)(
        { program: 'ape', args: ['dev'], json: false, environment: {} },
        cwd,
      );
      expect(start.mock.calls[0]?.[0].environment?.EXPO_PUBLIC_STUDIO_ORIGIN).toBeUndefined();
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('canonicalizes every listener address before printing and passing public launch context', () => {
    vi.stubEnv('APE_ENV', 'development');
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', undefined);
    for (const [port, address, scheme, expected] of [
      [80, '127.0.0.1', 'http:', 'http://127.0.0.1'],
      [443, '127.0.0.1', 'https:', 'https://127.0.0.1'],
      [443, '127.0.0.1', 'http:', 'http://127.0.0.1:443'],
      [8500, '127.0.0.1', 'http:', 'http://127.0.0.1:8500'],
      [80, '[::1]', 'http:', 'http://[::1]'],
      [443, '::1', 'https:', 'https://[::1]'],
      [8500, '[::1]', 'http:', 'http://[::1]:8500'],
    ] as const) {
      const origin = localStudioOrigin(port, address, scheme);
      expect(origin).toBe(expected);
      const start = vi.fn<Start>(() => new EventEmitter() as ChildProcess);
      studioDevStart(() => origin, start)({ program: 'ape', args: ['dev'], json: false }, '.');
      expect(start.mock.calls[0]?.[0].environment?.EXPO_PUBLIC_STUDIO_ORIGIN).toBe(expected);
      for (const file of [
        '../../apps/playground/app/metro.config.js',
        './templates/product/apps/app/metro.config.cjs',
      ]) {
        expect(prototypeMetro(file, origin).env.EXPO_PUBLIC_STUDIO_ORIGIN).toBe(expected);
        expect(
          prototypeMetro(file, origin).headers('/prototype?apeNav=x')['Content-Security-Policy'],
        ).toBe(`frame-ancestors ${expected}`);
      }
    }
  });
  it('uses the exact loopback listener port, without the console, tokens or a hostname alias', () => {
    expect(localStudioOrigin(49171)).toBe('http://127.0.0.1:49171');
    for (const port of [0, -1, 65536, Number.NaN, 1.5])
      expect(localStudioOrigin(port)).toBeUndefined();
  });
  it.each([
    { APE_ENV: 'development', EXPO_PUBLIC_STUDIO_ORIGIN: 'https://configured.example.test' },
    { APE_ENV: 'production' },
    { APE_ENV: 'staging' },
  ])('leaves explicitly configured or production-like launch context alone (%j)', (environment) => {
    const start = vi.fn<Start>(() => new EventEmitter() as ChildProcess);
    studioDevStart(() => localStudioOrigin(49171), start)(
      { program: 'ape', args: ['dev'], json: false, environment },
      '.',
    );
    expect(start.mock.calls[0]?.[0].environment).toEqual(environment);
  });
});

it.each([
  ['http://localhost:49171', 'http://127.0.0.1:49171'],
  ['http://localhost:49172', undefined],
  ['https://localhost:49171', undefined],
  ['http://studio.example.test:49171', undefined],
  ['http://localhost.example:49171', undefined],
  ['http://localhost:49171/path', undefined],
])('F116 launch preserves remote/other-port trust: %s', (configured, expected) => {
  expect(
    studioLaunchOrigin(undefined, 'http://127.0.0.1:49171', {
      EXPO_PUBLIC_STUDIO_ORIGIN: configured,
    }),
  ).toBe(expected);
});
it('F116 starts an old product Metro config with the numeric alias from its app dotenv', () => {
  const root = mkdtempSync(join(tmpdir(), 'f116-origin-'));
  try {
    const app = join(root, 'apps', 'app');
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, 'package.json'), '{}');
    writeFileSync(join(app, '.env.local'), 'EXPO_PUBLIC_STUDIO_ORIGIN=http://localhost:49171');
    const start = vi.fn<Start>(() => new EventEmitter() as ChildProcess);
    studioDevStart(() => localStudioOrigin(49171), start)(
      { program: 'ape', args: ['dev'], json: false, environment: {} },
      root,
    );
    expect(start.mock.calls[0]?.[0].environment?.EXPO_PUBLIC_STUDIO_ORIGIN).toBe(
      'http://127.0.0.1:49171',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
