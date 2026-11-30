import { expect, it } from 'vitest';
import { Redactor, redactedStream, redactOutput } from './commands/ui/redacted-stream.ts';
import { redactionCases } from './test/command-redaction-fixture.ts';

const fixtures = [
  { name: 'a|bc|def multi-secret leak', values: ['uvwxyz', 'abcdef'], text: 'abcdef' },
  { name: 'two secrets surrounded by text', values: ['abcdef', 'uvwxyz'], text: '<abcdef/uvwxyz>' },
  { name: 'one secret prefixes another', values: ['abc', 'abcdef'], text: '<abcdef/abc>' },
  {
    name: 'hold back prefixes of every value after sorting',
    values: ['abc', 'xyzuvw', 'abcdef', 'xy'],
    text: '<xyzuvw/xy/abcdef/abc>',
  },
  {
    name: 'duplicate and empty values',
    values: ['abc', '', 'abcdef', 'abc', 'abcdef', ''],
    text: '<abcdef/abc>',
  },
  { name: 'whitespace-only values', values: ['      ', '\t \r\n \t'], text: '<      /\t \r\n \t>' },
  {
    name: 'padded secret and its trimmed form',
    values: ['      ', '  s3cr3t-value  ', 's3cr3t-value'],
    text: '<  s3cr3t-value  /s3cr3t-value/      >',
  },
  { name: 'self overlap', values: ['abab', 'aaaa'], text: '<ababab/aaaaa>' },
  { name: 'suffix and prefix overlap', values: ['abc', 'cde', 'def'], text: '<abcdef/cde>' },
  { name: 'regex metacharacters', values: ['a.b', '[x]', '*+'], text: '<a.b/[x]/*+>' },
  { name: 'UTF-8 split inside characters', values: ['密x', '🐒', 'é'], text: '<密x/🐒/é>' },
  { name: 'one-character secrets', values: ['X', 'Y', 'Z'], text: '<XX/XYZ/YZ>' },
  { name: 'end flushes an incomplete prefix', values: ['abcdef', 'uvwxyz'], text: '~abc' },
];

// Independent character coverage oracle: every occurrence contributes, including overlaps.
function whole(text: string, values: readonly string[]): string {
  const hidden = Array<boolean>(text.length).fill(false);
  for (let at = 0; at < text.length; at++) {
    for (const value of values) {
      if (value.trim() && text.startsWith(value, at)) hidden.fill(true, at, at + value.length);
    }
  }
  let result = '';
  for (let at = 0; at < text.length; at++) {
    if (!hidden[at]) result += text[at];
    else if (!hidden[at - 1]) result += '[redacted]';
  }
  return result;
}

function* partitions(bytes: Buffer): Generator<Buffer[]> {
  yield [bytes];
  for (let first = 1; first < bytes.length; first++) {
    yield [bytes.subarray(0, first), bytes.subarray(first)];
    for (let second = first + 1; second < bytes.length; second++)
      yield [bytes.subarray(0, first), bytes.subarray(first, second), bytes.subarray(second)];
  }
  yield Array.from(bytes, (_, at) => bytes.subarray(at, at + 1));
  let seed = 42;
  for (let trial = 0; trial < 32; trial++) {
    const chunks: Buffer[] = [];
    for (let at = 0; at < bytes.length; ) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const next = Math.min(bytes.length, at + 1 + (seed % 7));
      chunks.push(bytes.subarray(at, next));
      at = next;
    }
    yield chunks;
  }
}

const cases = [...fixtures, ...redactionCases]
  .flatMap((f) => [f, { ...f, name: `${f.name}, reversed`, values: [...f.values].reverse() }])
  .map((f) => {
    const bytes = Buffer.from(f.text);
    return {
      ...f,
      bytes,
      probes: 34 + bytes.length - 1 + ((bytes.length - 1) * (bytes.length - 2)) / 2,
    };
  });

it.each(cases)('$name: $probes byte partitions', ({ values, text, bytes, probes }) => {
  const expected = whole(text, values);
  expect(redactOutput(text, values).text).toBe(expected);
  let tested = 0;
  for (const chunks of partitions(bytes)) {
    const redactor = new Redactor(values);
    const context = chunks.map((chunk) => chunk.toString('hex')).join('|');
    let actual = '';
    for (const chunk of chunks) {
      actual += redactor.write(chunk);
      expect(Reflect.get(redactor, 'pending').length, context).toBeLessThanOrEqual(
        Math.max(0, ...values.map((value) => value.length)),
      );
    }
    actual += redactor.end();
    expect(actual, context).toBe(expected);
    for (const value of values) if (value.trim()) expect(actual, context).not.toContain(value);
    expect(redactor.end(), context).toBe('');
    expect(Reflect.get(redactor, 'pending'), context).toBe('');
    expect(Reflect.get(redactor, 'covered'), context).toBe(-1);
    tested++;
  }
  expect(tested).toBe(probes);
});

it('bounds the held suffix through an arbitrarily long merged span', () => {
  const redactor = new Redactor(['ababab', 'bababa']);
  let actual = '';
  for (let count = 0; count < 2000; count++) {
    actual += redactor.write(Buffer.from('ab'));
    expect(Reflect.get(redactor, 'pending').length).toBeLessThanOrEqual(6);
  }
  expect(actual + redactor.end()).toBe('[redacted]');
  expect(Reflect.get(redactor, 'pending')).toBe('');
});

it('retains only a possible secret suffix, and none with no hidden values', () => {
  const redactor = new Redactor(['abcdef']);
  expect(redactor.write(Buffer.from('ordinary abc'))).toBe('ordinary ');
  expect(Reflect.get(redactor, 'pending')).toBe('abc');
  expect(redactor.write(Buffer.from('x'))).toBe('abcx');
  expect(Reflect.get(redactor, 'pending')).toBe('');
  const empty = new Redactor([]);
  expect(empty.write(Buffer.from('ordinary abc'))).toBe('ordinary abc');
  expect(Reflect.get(empty, 'pending')).toBe('');
  expect(empty.end()).toBe('');
});

it('redacts the longest secret as one marker regardless of caller order', () => {
  const redactor = new Redactor(['abc', 'abcdef']);
  expect(redactor.write(Buffer.from('abcdef')) + redactor.end()).toBe('[redacted]');
});

it('leaves six spaces intact when a whitespace-only value is supplied', () => {
  const redactor = new Redactor(['      ']);
  expect(redactor.write(Buffer.from('before      after')) + redactor.end()).toBe(
    'before      after',
  );
});

it('does not leak abcdef split a|bc|def with another secret present', () => {
  const redactor = new Redactor(['uvwxyz', 'abcdef']);
  expect(
    redactor.write(Buffer.from('a')) +
      redactor.write(Buffer.from('bc')) +
      redactor.write(Buffer.from('def')) +
      redactor.end(),
  ).toBe('[redacted]');
  expect(redactor.end()).toBe('');
});

it.each([[], [''], ['', ''], ['', 'secret', '']].map((values) => ({ values })))(
  'ignores empty values in $values',
  async ({ values }) => {
    const stream = redactedStream(values);
    let actual = '';
    stream.on('data', (chunk: Buffer) => {
      actual += chunk.toString();
    });
    const done = new Promise<void>((resolve, reject) => {
      stream.once('end', resolve);
      stream.once('error', reject);
    });
    stream.write('before sec');
    stream.end('ret after');
    await done;
    expect(actual).toBe(
      values.includes('secret') ? 'before [redacted] after' : 'before secret after',
    );
  },
);
