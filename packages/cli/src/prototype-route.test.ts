import { expect, it } from 'vitest';
import { prototypeMetro } from './test/prototype-metro-fixture.ts';

const configs = [
  '../../apps/playground/app/metro.config.js',
  './templates/product/apps/app/metro.config.cjs',
] as const;
it.each([
  ['/prototype', 'home'],
  ['/prototype/', 'home'],
  ['//prototype///', 'home'],
  ['/prototype/index', 'home'],
  ['/prototype/index/', 'home'],
  ['/prototype.html', 'home'],
  ['/%70rototype', 'home'],
  ['/prototype%2Findex', 'home'],
  ['/%2fprototype/', 'home'],
  ['/Prototype', 'invalid'],
  ['/PROTOTYPE', 'invalid'],
  ['/prototype;param', 'invalid'],
  ['/prototype/index;param', 'invalid'],
  ['/prototype#fragment', 'invalid'],
  ['/prototype%23fragment', 'invalid'],
  ['/prototype%3fapeNav=x', 'invalid'],
  ['/prototype%252findex', 'invalid'],
  ['/unknown', 'unknown'],
  ['/prototype/./', 'invalid'],
  ['/prototype/../prototype', 'invalid'],
  ['/%2e/prototype', 'invalid'],
  ['/prototype/%2E%2e/prototype', 'invalid'],
  ['/prototype%2f..%2fprototype', 'invalid'],
  ['/prototype%zz', 'invalid'],
  ['https://app.test/prototype', 'invalid'],
  ['/prototype\\x', 'invalid'],
  ['/', 'other'],
  ['/_scene', 'other'],
  ['/assets/image.svg', 'other'],
  ['/app.js', 'other'],
])('both copies classify the complete route table equally: %s -> %s', (path, page) => {
  const left = prototypeMetro(configs[0], 'https://studio.example.test');
  const right = prototypeMetro(configs[1], 'https://studio.example.test');
  const marked = `${path}?apeNav=fixture`;
  const expected =
    page === 'home' ? 'frame-ancestors https://studio.example.test' : "frame-ancestors 'none'";
  for (const config of [left, right]) {
    expect(config.headers(marked)['Content-Security-Policy']).toBe(expected);
    expect(config.response(marked).status).toBe(page === 'invalid' ? 400 : 200);
  }
  expect(left.route(path)).toEqual(right.route(path));
  expect(left.route(path)?.page).toBe(page);
});
