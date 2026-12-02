import { afterEach, describe, expect, it } from 'vitest';
import { exportRoot, isPrototypePage, isScenePage } from './page.ts';

describe('prototype pages', () => {
  it('are the viewer and the admin scenes, on the development server and in an export', () => {
    const pages = [
      '/prototype',
      '/_scene',
      '/prototype/',
      '/prototype/_scene',
      '/prototype/_scene/',
    ];
    expect(pages.filter(isPrototypePage)).toEqual(pages);
    const console = ['/', '/inbox', '/prototypes', '/inbox/_scene', '/_scene/x', '/prototype/x'];
    expect(console.filter(isPrototypePage)).toEqual([]);
  });

  it('tell a scene page from the viewer', () => {
    expect(['/_scene', '/_scene/', '/prototype/_scene/'].every(isScenePage)).toBe(true);
    expect(['/prototype', '/prototype/', '/a_scene'].some(isScenePage)).toBe(false);
  });

  it('are only the old paths on a development server, whatever the product calls its pages', () => {
    const own = ['/s/abc/prototype/', '/projects/prototype', '/projects/prototype/_scene/'];
    expect(own.some(isPrototypePage)).toBe(false);
    expect(exportRoot()).toBe('');
  });

  describe('in an export served under another path', () => {
    afterEach(() => {
      globalThis.__APE_EXPORT__ = undefined;
    });

    it('are the export’s pages wherever the address puts them, its root the one it names', () => {
      globalThis.__APE_EXPORT__ = '/s/abc/';
      const pages = [
        '/s/abc/prototype/',
        '/s/abc/prototype',
        '/s/abc/prototype/_scene/',
        '//other.example/..%2Fs/abc/prototype/_scene/',
      ];
      expect(pages.filter(isPrototypePage)).toEqual(pages);
      expect(['/prototype/', '/_scene'].every(isPrototypePage)).toBe(true);
      const others = ['/s/abc/', '/s/abc/inbox/_scene', '/s/prototypes/', '/s/abc/prototype/x'];
      expect(others.some(isPrototypePage)).toBe(false);
      expect(exportRoot()).toBe('/s/abc');
    });

    it('ignore a root that is not a path on this site', () => {
      for (const root of [
        '//evil.example/',
        '/\\evil.example/',
        'https://evil.example/',
        's/abc/',
        '/s/abc',
      ]) {
        globalThis.__APE_EXPORT__ = root;
        expect(exportRoot(), root).toBe('');
        expect(isPrototypePage('/s/abc/prototype/'), root).toBe(false);
        expect(isPrototypePage('/prototype/'), root).toBe(true);
      }
    });
  });
});
