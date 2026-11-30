import { expect, it } from 'vitest';
import { parseReportedChoice } from './commands/ui/chat/auto-choice.ts';
import { supportedChoices } from './commands/ui/chat/supported-choices.ts';

const supported = supportedChoices('claude', '2.1.41', ['haiku', 'sonnet']);
const id = 'ape-0123456789abcdef0123456789abcdef';
const line = `ape-choice: turn=${id} model=haiku effort=high`;
const choice = { model: 'haiku', effort: 'high' };
const parse = (text: string) => parseReportedChoice(text, supported, id);

it.each(['\n', '\r\n'])('accepts complete physical lines separated by %j', (separator) => {
  expect(parse(['Choosing.', line, 'More text.'].join(separator))).toEqual(choice);
  expect(parse([line, line].join(separator))).toEqual(choice);
});

it.each([
  line.replace(id, '<launch-id>'),
  line.replace(id, 'ape-fedcba9876543210fedcba9876543210'),
  line.replace(` turn=${id}`, ''),
  line.replace('haiku', 'gpt-6.1-sol'),
  line.replace('high', 'ultra'),
  line.replace('high', 'auto'),
  line.replace('haiku', 'haiku;pwd'),
  line.replace('haiku', 'hai\nku'),
  line.replace('haiku', 'hai\rku'),
  line.replace(id, `${id}\n`),
  `${line} extra=ignored`,
  `${line}${' '.repeat(200)}`,
  `Your launch id for this turn is ${id}; write it in place of <launch-id>.`,
])('ignores missing, stale, malformed or unsupported evidence %j', (text) => {
  expect(parse(text)).toBeUndefined();
});

it('requires agreement among valid lines; wrong ids and placeholders do not vote', () => {
  expect(parse(`${line}\n${line.replace('haiku', 'sonnet')}`)).toBeUndefined();
  expect(parse(`${line}\n${line.replace('high', 'low')}`)).toBeUndefined();
  for (const other of ['<launch-id>', 'ape-fedcba9876543210fedcba9876543210'])
    expect(parse(`${line.replace(id, other).replace('high', 'low')}\n${line}`)).toEqual(choice);
});

it('does not constrain the surrounding reply size or punctuation', () => {
  expect(parse(`${'x'.repeat(20_000)}\n${line}\nIt's done; a < b. [1]`)).toEqual(choice);
});

it('bounds the whole physical line at 200 characters', () => {
  expect(parse(line.padStart(200))).toEqual(choice);
  expect(parse(line.padStart(201))).toBeUndefined();
});

it('refuses values unavailable to this adapter or version', () => {
  expect(
    parseReportedChoice(line, supportedChoices('opencode', '1.0.0', ['haiku']), id),
  ).toBeUndefined();
  expect(
    parseReportedChoice(
      line.replace('high', 'max'),
      supportedChoices('codex', '0.166.0', ['haiku']),
      id,
    ),
  ).toBeUndefined();
});

it.each(['\0', '\v', '\f', '\u0085', '\u2028', '\u2029'])(
  'rejects control %j inside a report',
  (control) => expect(parse(line.replace(' effort=', `${control}effort=`))).toBeUndefined(),
);
