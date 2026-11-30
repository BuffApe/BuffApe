import { describe, expect, it } from 'vitest';
import { prototypeMetro } from './test/prototype-metro-fixture.ts';

const configs = [
  '../../apps/playground/app/metro.config.js',
  './templates/product/apps/app/metro.config.cjs',
];
describe.each(configs)('development prototype headers: %s', (file) => {
  it.each([
    '/prototype/',
    '//prototype///',
    '/prototype/index',
    '/prototype.html',
    '/%70rototype',
    '/prototype%2findex',
  ])('%s has the same studio-only header as the served home', (path) => {
    expect(prototypeMetro(file, 'https://studio.example.test').headers(`${path}?apeNav=x`)).toEqual(
      {
        'Content-Security-Policy': 'frame-ancestors https://studio.example.test',
      },
    );
  });
  it('allows exactly the actual studio origin, independently of the console, only on the home route', () => {
    const f = prototypeMetro(file, 'https://studio.example.test:8443');
    expect(f.env.EXPO_PUBLIC_STUDIO_ORIGIN).toBe('https://studio.example.test:8443');
    expect(f.headers('/prototype?embed=1&apeNav=fixture')).toEqual({
      'Content-Security-Policy': 'frame-ancestors https://studio.example.test:8443',
    });
    expect(f.headers('/')).toEqual({ 'X-Frame-Options': 'DENY' });
    expect(f.headers('/prototype?embed=1&mode=light&locale=en')).toEqual({
      'X-Frame-Options': 'DENY',
    });
    expect(f.headers('/prototype/other')).toEqual({
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'",
    });
  });
  it.each([
    undefined,
    '',
    'javascript:x',
    'http://127.0.0.1:8500/private/path',
    'https://studio.example.test/./',
    'https://studio.example.test/private/../',
    'https://studio.example.test/%2e',
    'https://studio.example.test/?',
    'https://studio.example.test/#',
    'https://u:p@studio.example.test',
    'https://studio.example.test/u%3ap%40host',
    'https://studio.example.test/?token=x',
    'https://studio.example.test/#x',
  ])('grants no ancestors for %j, even with a valid console address', (origin) => {
    expect(prototypeMetro(file, origin).env.EXPO_PUBLIC_STUDIO_ORIGIN).toBe('');
    expect(prototypeMetro(file, origin).headers('/prototype?apeNav=fixture')).toEqual({
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'",
    });
  });
});
