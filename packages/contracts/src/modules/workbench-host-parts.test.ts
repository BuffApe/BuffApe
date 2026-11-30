import { describe, expect, it } from 'vitest';
import { hostPartSourcesSchema } from './workbench-host-parts.ts';

describe('host-owned source descriptors', () => {
  it.each(['/', '/parts/machine.js', '/parts/a.js?v=1#entry', '/parts/a.js?x=</script>&q="'])(
    'accepts %s',
    (url) => {
      expect(hostPartSourcesSchema.parse({ 'top.end': url })).toEqual({ 'top.end': url });
    },
  );
  it.each([
    '',
    'a.js',
    'https://foreign.test/a.js',
    'http://studio.invalid/a',
    'data:text/javascript,x',
    'javascript:alert(1)',
    '//foreign.test/a',
    '///foreign.test/a',
    '/\\foreign.test/a',
    '/a\\b',
    '/a\n.js',
    '/a\r.js',
    '/a\t.js',
    '/a\x00.js',
    '/a\x7f.js',
    '/a\u0085.js',
    '/a\u009f.js',
    ' /a.js',
  ])('rejects %j', (url) => {
    expect(hostPartSourcesSchema.safeParse({ 'top.end': url }).success).toBe(false);
  });
  it('accepts only the five module places, optionally absent', () => {
    expect(hostPartSourcesSchema.parse({})).toEqual({});
    const all = {
      'top.end': '/t.js',
      'agents.end': '/a.js',
      'top.below': '/u.js',
      'setup.end': '/s.js',
      'issues.top': '/i.js',
    };
    expect(hostPartSourcesSchema.parse(all)).toEqual(all);
    expect(hostPartSourcesSchema.safeParse({ 'setup.end': 'a.js' }).success).toBe(false);
    expect(hostPartSourcesSchema.safeParse({ 'issues.top': '//x.test/a' }).success).toBe(false);
    // The data places are never module sources.
    expect(hostPartSourcesSchema.safeParse({ 'issues.source': '/a.js' }).success).toBe(false);
    expect(hostPartSourcesSchema.safeParse({ 'work.changes': '/a.js' }).success).toBe(false);
    expect(hostPartSourcesSchema.safeParse({ 'rail.end': '/a.js' }).success).toBe(false);
    expect(hostPartSourcesSchema.safeParse({ 'top.end': 1 }).success).toBe(false);
  });
});
