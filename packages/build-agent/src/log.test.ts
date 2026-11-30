import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { errorLines, openLog, readLog, redactor } from './log.ts';

// Independent oracle: inspect each character's coverage in the original text.
function expected(text: string, values: readonly string[]): string {
  const hidden = Array<boolean>(text.length).fill(false);
  for (let at = 0; at < text.length; at++)
    for (const value of values)
      if (value && text.startsWith(value, at)) hidden.fill(true, at, at + value.length);
  return Array.from({ length: text.length }, (_, at) =>
    hidden[at] ? (hidden[at - 1] ? '' : '[secret]') : text[at],
  ).join('');
}

const cases = [
  { name: 'overlapping values', values: ['xxxxyyyy', 'yyyyzzzz'], text: '<xxxxyyyyzzzz>' },
  { name: 'self-overlap', values: ['aa'], text: '<aaa>' },
  { name: 'longer self-overlap', values: ['abab'], text: '<ababab>' },
  { name: 'containment', values: ['bc', 'abcd'], text: '<abcd/bc>' },
  { name: 'a value twice', values: ['abc'], text: '<abc/abc>' },
  { name: 'touching spans', values: ['abc', 'def'], text: '<abcdefabc>' },
  { name: 'no match', values: ['abc'], text: '<unchanged>' },
  { name: 'no values', values: [], text: '<unchanged>' },
  { name: 'empty text', values: ['aa'], text: '' },
  { name: 'empty values', values: ['', 'aa', ''], text: '<aaa>' },
  { name: 'never rescans a marker', values: ['a', 'secret'], text: '<a/secret>' },
  { name: 'whitespace stays a secret', values: ['  '], text: '<   >' },
  { name: 'literal metacharacters', values: ['$&[', '[x]'], text: '<$&[x]>' },
  { name: 'Unicode overlap', values: ['é🐒', '🐒界'], text: '<é🐒界>' },
].flatMap((test) => [
  test,
  { ...test, name: `${test.name}, reversed`, values: [...test.values].reverse() },
]);

it.each(cases)('$name: covers every secret character', ({ values, text }) => {
  const redact = redactor(Object.fromEntries(values.map((value, at) => [`KEY_${at}`, value])));
  expect(redact(text)).toBe(expected(text, values));
});

it('covers every occurrence against the oracle for short repeated strings', () => {
  const values = ['a', 'b', 'aa', 'ab', 'ba', 'bb', 'aba'];
  for (let bits = 1; bits < 64; bits++) {
    const text = bits.toString(2).slice(1).replaceAll('0', 'a').replaceAll('1', 'b');
    for (const first of values)
      for (const second of values) {
        const secrets = { FIRST: first, SECOND: second };
        expect(redactor(secrets)(text), JSON.stringify({ text, secrets })).toBe(
          expected(text, [first, second]),
        );
      }
  }
});

describe('the log', () => {
  it.each([
    { secret: 'a\r', output: 'a\r', clean: '[secret]\n' },
    { secret: 'a\rb', output: 'a\rb\n', clean: '[secret]\n[secret]\n' },
    { secret: 'x\r\ny', output: 'x\r\ny\n', clean: '[secret]\n[secret]\n' },
    {
      secret: 'alpha\rbeta',
      output: 'progress alpha\rprogress beta\r',
      clean: 'progress [secret]\nprogress [secret]\n',
    },
  ])('hides each secret line with CR, LF or CRLF: $secret', async ({ secret, output, clean }) => {
    const file = join(await mkdtemp(join(tmpdir(), 'build-agent-log-')), 'log.txt');
    const log = openLog(file, { KEY: secret });
    log.write(output);
    await log.close();
    expect(await readFile(file, 'utf8')).toBe(clean);
    expect(log.tail.filter(Boolean)).toEqual(clean.trimEnd().split('\n'));
    expect(redactor({ KEY: secret })('a/b/x/y/alpha/beta')).toBe(
      expected('a/b/x/y/alpha/beta', secret.split(/\r\n|\r|\n/).filter(Boolean)),
    );
  });

  it('documents that a secret straddling a 64 KB line with no newline can show', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'build-agent-log-')), 'log.txt');
    const log = openLog(file, { KEY: 'aa' });
    const prefix = '!'.repeat(65_536);
    log.write(`${prefix}a`);
    log.write('a\n');
    await log.close();
    expect(await readFile(file, 'utf8')).toBe(`${prefix}a\na\n`);
    expect(log.tail).toEqual([`${prefix}a`, 'a']);
  });

  it('hides overlapping secret lines across output chunks and keeps line boundaries', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'build-agent-log-')), 'log.txt');
    const log = openLog(file, { KEY: 'xxxxyyyy\r\nyyyyzzzz\n', EMPTY: '' });
    for (const chunk of ['<xxxx', 'yyyy', 'zzzz>\r\n<xxxxyyyy\n', 'yyyy', 'zzzz>'])
      log.write(chunk);
    await log.close();
    expect(await readFile(file, 'utf8')).toBe('<[secret]>\n<[secret]\n[secret]>\n');
    expect(log.tail).toEqual(['<[secret]>', '<[secret]', '[secret]>']);
  });

  it('redacts every line of each secret, even split across chunks', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'build-agent-log-')), 'log.txt');
    const log = openLog(file, { TOKEN: 'abcdef123456', KEY: 'line-one\nline-two', EMPTY: '' });
    log.write('token abcdef');
    log.write('123456 here\r\nkey line-one, then line-two\n');
    log.write('no newline at the end');
    await log.close();
    const text = await readFile(file, 'utf8');
    expect(text).toBe('token [secret] here\nkey [secret], then [secret]\nno newline at the end\n');
    expect(log.tail.at(-1)).toBe('no newline at the end');
    expect(redactor({})('as is')).toBe('as is');
  });

  it('writes a line with no newline once it is long', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'build-agent-log-')), 'log.txt');
    const log = openLog(file, {});
    log.write('x'.repeat(70_000));
    log.write('y\n');
    log.write('progress 1%\rprogress 2%\r');
    await log.close();
    const lines = (await readFile(file, 'utf8')).split('\n');
    expect(lines.slice(1)).toEqual(['y', 'progress 1%', 'progress 2%', '']);
  });

  it('reads from an offset, and nothing before it exists', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'build-agent-log-'));
    expect((await readLog(join(dir, 'none.txt'), 0)).length).toBe(0);
    const log = openLog(join(dir, 'log.txt'), {});
    log.write('one\ntwo\n');
    await log.close();
    expect((await readLog(join(dir, 'log.txt'), 4)).toString()).toBe('two\n');
    expect((await readLog(join(dir, 'log.txt'), 99)).length).toBe(0);
  });

  it('finds the error lines, or else the last lines', () => {
    expect(errorLines(['a', 'error: b', 'c', 'Build FAILED', ''])).toEqual([
      'error: b',
      'Build FAILED',
    ]);
    expect(errorLines(['a', '', 'b', 'c'], 2)).toEqual(['b', 'c']);
  });
});
