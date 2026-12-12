import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkServed,
  matchesPage,
  normalizePagePath,
  pagePatterns,
  RESERVED_PAGE_PARTS,
} from './patterns.ts';

const handler = async () => ({ status: 200, html: '' });
const pkg = (key: string, ...paths: string[]) => ({
  key,
  pages: paths.map((path) => ({ path, handler })),
});

describe('page patterns', () => {
  it('takes exact paths and prefixes ending in /*', () => {
    expect(pagePatterns([pkg('docs', '/docs/*', '/pricing', '/llms.txt')])).toEqual([
      { path: '/docs/*', module: 'docs' },
      { path: '/pricing', module: 'docs' },
      { path: '/llms.txt', module: 'docs' },
    ]);
  });

  it.each([
    'docs/*',
    '/docs/',
    '/Docs/*',
    '/docs/*/x',
    '/docs/:slug',
    '/docs//x',
    '/docs/../v1',
    '/docs/./x',
    '/docs*',
    '/docs/%2e%2e',
  ])('refuses %s, which is not a plain path or prefix', (path) => {
    expect(() => pagePatterns([pkg('docs', path)])).toThrow(/is not an exact path or a prefix/);
  });

  it.each([
    '/v1/*',
    '/v1/notes',
    '/health',
    '/mcp/*',
    '/dev/emails',
    '/console.json',
    '/index.html',
    '/assets/*',
    '/firebase-messaging-sw.js',
    '/firebase-cloud-messaging-push-scope',
    '/manifest.webmanifest',
    '/admin/*',
    '/operations/jobs',
    '/ext/*',
    '/oauth/*',
    '/oauth/consent',
    '/your-sign-in',
    '/app',
    '/app/*',
  ])('refuses %s, under a path the product uses', (path) => {
    expect(() => pagePatterns([pkg('docs', path)])).toThrow(/which the product uses/);
  });

  it('refuses two packages claiming the same or overlapping paths, naming both', () => {
    expect(() => pagePatterns([pkg('docs', '/docs/*'), pkg('blog', '/docs/*')])).toThrow(
      'blog: the page path "/docs/*" overlaps "/docs/*", which docs declares.',
    );
    expect(() => pagePatterns([pkg('docs', '/docs/*'), pkg('blog', '/docs/intro')])).toThrow(
      /overlaps/,
    );
    expect(() => pagePatterns([pkg('docs', '/docs'), pkg('blog', '/docs/*')])).toThrow(/overlaps/);
    expect(() => pagePatterns([pkg('docs', '/pricing', '/pricing')])).toThrow(/overlaps/);
    expect(pagePatterns([pkg('docs', '/docs/*'), pkg('blog', '/blog/*')])).toHaveLength(2);
  });

  it('lets one package declare a prefix and its own root', () => {
    expect(pagePatterns([pkg('docs', '/docs', '/docs/*')])).toEqual([
      { path: '/docs', module: 'docs' },
      { path: '/docs/*', module: 'docs' },
    ]);
  });

  it('resolves pages declared as a function of the app, and needs the app for them', () => {
    const localized = {
      key: 'docs',
      pages: (app: { product: { locales: readonly string[] } }) =>
        app.product.locales.map((l, i) => ({ path: i ? `/${l}/docs/*` : '/docs/*', handler })),
    };
    const app = { product: { locales: ['en', 'es'] } } as never;
    expect(pagePatterns([localized], app)).toEqual([
      { path: '/docs/*', module: 'docs' },
      { path: '/es/docs/*', module: 'docs' },
    ]);
    expect(() => pagePatterns([localized])).toThrow(/need the app/);
  });
});

describe('a request path, normalized', () => {
  it.each([
    ['/docs/x', '/docs/x'],
    ['/docs/x?q=1', '/docs/x'],
    ['/docs//x', '/docs/x'],
    ['//docs/x', '/docs/x'],
    ['/docs/./x', '/docs/x'],
    ['/docs/a/../x', '/docs/x'],
    ['/docs/../v1/notes', '/v1/notes'],
    ['/docs/%2e%2e/v1/notes', '/v1/notes'],
    ['/docs/a/%2E%2E/%2e%2e/x', '/x'],
    ['/docs/%2E%2E/%2e%2e/x', null],
    ['/docs/', '/docs/'],
    ['/docs/a/..', '/docs/'],
    ['/docs/caf%C3%A9', '/docs/café'],
  ] as const)('%s is %s', (url, path) => expect(normalizePagePath(url)).toBe(path));

  it.each([
    '/docs/a%2fb',
    '/docs/a%2Fb',
    '/docs/a%5cb',
    '/docs\\x',
    '/docs/%00',
    '/docs/%0a',
    '/docs/%zz',
    '/..',
    '/docs/../../x',
    'docs/x',
  ])('%s is refused', (url) => expect(normalizePagePath(url)).toBeNull());

  it('matches an exact path, or anything under a prefix, and nothing else', () => {
    expect(matchesPage('/pricing', '/pricing')).toBe(true);
    expect(matchesPage('/pricing', '/pricing/')).toBe(false);
    expect(matchesPage('/docs/*', '/docs/')).toBe(true);
    expect(matchesPage('/docs/*', '/docs/a/b')).toBe(true);
    expect(matchesPage('/docs/*', '/docs')).toBe(false);
    expect(matchesPage('/docs/*', '/docsx/a')).toBe(false);
    expect(matchesPage('/docs/*', '/v1/notes')).toBe(false);
  });
});

/** Every file under a folder, skipping the console's prototype, tests and translations. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return ['prototype', 'lang', 'i18n'].includes(entry.name) ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

describe("the admin console's own paths", () => {
  it('are all reserved: a new top-level console path fails here until it is', () => {
    const admin = fileURLToPath(new URL('../../../admin-shell/src', import.meta.url));
    const firsts = new Set<string>();
    for (const file of sources(admin)) {
      const text = readFileSync(file, 'utf8');
      for (const [, path] of text.matchAll(
        /(?:\bpath:\s*|_(?:PATH|SCOPE)\s*=\s*)['"`](\/[^'"`$]*)/g,
      )) {
        const first = path?.split('/')[1];
        if (first) firsts.add(first);
      }
    }
    expect(firsts.size).toBeGreaterThan(5);
    expect([...firsts].filter((first) => !RESERVED_PAGE_PARTS.includes(first))).toEqual([]);
  });

  it("refuses a page over a product's own admin screen and everything under it", () => {
    const pages = pagePatterns([pkg('docs', '/reports/*')]);
    expect(() =>
      checkServed(pages, ['/reports'], 'an admin screen in admin/src/main.tsx', true),
    ).toThrow(
      'docs: the page path "/reports/*" overlaps /reports, an admin screen in admin/src/main.tsx.',
    );
    expect(() =>
      checkServed(pagePatterns([pkg('docs', '/reports/x')]), ['/reports'], 'a screen', true),
    ).toThrow(/overlaps/);
    expect(() => checkServed(pages, ['/report'], 'a screen', true)).not.toThrow();
    // Caddy matches whatever the case: so does the check, for screens and served routes alike.
    expect(() => checkServed(pages, ['/Reports'], 'a screen', true)).toThrow(/overlaps \/Reports/);
    expect(() => checkServed(pages, ['/REPORTS/:id'])).toThrow(/already serves/);
  });
});
