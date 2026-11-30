import { defineModule, type ServiceTestResult } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { OpsService } from './entities.ts';
import ops from './manifest.ts';

let answer: ServiceTestResult | Error | string = { ok: true };
const service = defineModule({
  key: 'demo',
  description: 'A service that echoes made-up credentials in failures.',
  services: {
    sample: {
      channel: 'email',
      label: 'demo.sample',
      fields: {
        first: { label: 'demo.first', secret: true, optional: true },
        second: { label: 'demo.second', secret: true, optional: true },
        plain: { label: 'demo.plain', optional: true },
      },
      async test() {
        if (typeof answer === 'string' || answer instanceof Error) throw answer;
        return answer;
      },
    },
  },
});

let t: TestApp;
const owner = actAs({
  kind: 'operator',
  id: '01928c6e-0000-7000-8000-00000000000a',
  roles: ['owner'],
});
const call = (method: 'GET' | 'POST' | 'PATCH', path: string, body?: object) =>
  t.server.inject({ method, url: `/v1/admin/services${path}`, headers: owner, body });

beforeAll(async () => {
  t = await createTestApp({ modules: [audit, ops, service] });
});
afterAll(async () => t?.close());

// Independent oracle: inspect each character's coverage in the original text.
function expected(text: string, values: readonly string[]): string {
  const hidden = Array<boolean>(text.length).fill(false);
  for (let at = 0; at < text.length; at++)
    for (const value of values)
      if (value && text.startsWith(value, at)) hidden.fill(true, at, at + value.length);
  return Array.from({ length: text.length }, (_, at) =>
    hidden[at] ? (hidden[at - 1] ? '' : '[secret]') : text[at],
  )
    .join('')
    .slice(0, 500);
}

const cases = [
  { name: 'overlap', values: ['xxxxyyyy', 'yyyyzzzz'], text: '<xxxxyyyyzzzz>' },
  { name: 'self-overlap', values: ['aa'], text: '<aaa>' },
  { name: 'longer self-overlap', values: ['abab'], text: '<ababab>' },
  { name: 'containment', values: ['bc', 'abcd'], text: '<abcd/bc>' },
  { name: 'a value twice', values: ['abc'], text: '<abc/abc>' },
  { name: 'touching spans', values: ['abc', 'def'], text: '<abcdefabc>' },
  { name: 'no match', values: ['abc'], text: '<unchanged>' },
  { name: 'no values', values: [], text: '<unchanged>' },
  { name: 'empty text', values: ['aa'], text: '' },
  { name: 'empty values', values: ['', 'aa'], text: '<aaa>' },
  { name: 'never rescans a marker', values: ['a', 'secret'], text: '<a/secret>' },
  { name: 'whitespace stays a secret', values: ['  '], text: '<   >' },
  { name: 'literal metacharacters', values: ['$&[', '[x]'], text: '<$&[x]>' },
  { name: 'Unicode overlap', values: ['é🐒', '🐒界'], text: '<é🐒界>' },
  {
    name: 'redacts before the 500-character cut',
    values: ['abcdef'],
    text: `${'!'.repeat(498)}abcdef`,
  },
].flatMap((test) => [
  test,
  { ...test, name: `${test.name}, reversed`, values: [...test.values].reverse() },
]);

it.each(cases)('$name: keeps returned and thrown reasons safe', async ({ values, text }) => {
  expect(
    (
      await call('PATCH', '/sample', {
        fields: { first: values[0] ?? '', second: values[1] ?? '', plain: 'visible' },
      })
    ).statusCode,
  ).toBe(200);
  if (values.some((value) => value && !value.trim())) {
    // The network schema trims new settings; existing stored strings reach scrub verbatim.
    await t.app.orm.em.fork().nativeUpdate(
      OpsService,
      { key: 'sample' },
      {
        secrets: JSON.stringify({ first: values[0] ?? '', second: values[1] ?? '' }),
      },
    );
  }
  for (const failure of [{ ok: false, reason: text } as const, new Error(text), text]) {
    answer = failure;
    const result = await call('POST', '/sample/test');
    expect(result.statusCode).toBe(200);
    expect(result.json().lastTest).toMatchObject({ ok: false, reason: expected(text, values) });
    const rows = (await call('GET', '')).json().items;
    expect(rows.find((row: { key: string }) => row.key === 'sample').lastTest.reason).toBe(
      expected(text, values),
    );
  }
});

it('keeps non-secret fields visible in provider reasons', async () => {
  await call('PATCH', '/sample', { fields: { first: '', second: '', plain: 'visible' } });
  answer = { ok: false, reason: 'still visible' };
  expect((await call('POST', '/sample/test')).json().lastTest.reason).toBe('still visible');
});
