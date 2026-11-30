import { describe, expect, it } from 'vitest';
import { isPrototypePage, isScenePage } from './page.ts';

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
});
