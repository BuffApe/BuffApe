import { expect, it } from 'vitest';
import { parseReportedChoice } from './commands/ui/chat/auto-choice.ts';
import { supportedChoices } from './commands/ui/chat/supported-choices.ts';

const supported = supportedChoices('claude', '2.1.41', ['haiku']);
const id = 'ape-0123456789abcdef0123456789abcdef';
const line = `ape-choice: turn=${id} model=haiku effort=high`;
const expected = { model: 'haiku', effort: 'high' };
const parse = (text: string) => parseReportedChoice(text, supported, id);

// Every historical context finding has one rule: only this launch's id is proof.
const contexts = [
  ['comment', '<!-- example', '-->'],
  ['processing instruction', '<?example > still inside', '?>'],
  ['doctype', '<!DOCTYPE html [<!ELEMENT x ANY>', ']>'],
  ['generic declaration', '<!example', '>'],
  ['multiline tag', '<pre\nclass="example"', '>body</pre>'],
  ['HTML attribute', '<pre title="greater >', '">body</pre>'],
  ['CDATA', '<![CDATA[ example', ']]>'],
  ['HTML body', '<blockquote>example', '</blockquote>'],
  ['inline code', 'Example: `', '`'],
  ['multiple backticks', 'Example: ``', '``'],
  ['backtick fence', '```text', '```'],
  ['tilde fence', '~~~text', '~~~'],
  ['indented fence', '    ```text', '    ```'],
  ['tab fence', '\t~~~text', '\t~~~'],
  ['Spanish quotes', '«', '»'],
  ['single angle quotes', '‹', '›'],
  ['curly quotes', '“', '”'],
  ['German quotes', '„', '“'],
  ['Japanese quotes', '「', '」'],
  ['Japanese double quotes', '『', '』'],
  ['single curly quotes', '‘', '’'],
  ['ASCII double quotes', '"', '"'],
  ['ASCII single quotes', "'", "'"],
  ['front matter', '---\ntitle: example', '---'],
  ['bold', '**example', '**'],
  ['emphasis', '_example', '_'],
  ['lazy blockquote', '> Quoted example', ''],
] as const;

it.each(contexts)('%s uses the id, even in an open or quoted context', (_name, open, close) => {
  for (const end of ['', `\n${close}`]) {
    expect(parse(`${open}\n\n${line}${end}`)).toEqual(expected);
    for (const other of ['<launch-id>', 'ape-fedcba9876543210fedcba9876543210'])
      expect(parse(`${open}\n\n${line.replace(id, other)}${end}`)).toBeUndefined();
  }
});

it.each(['> ', '>> ', ' > > ', '    ', '\t'])(
  'counts a deliberate report with prefix %j, including quoted blocks',
  (prefix) => {
    expect(parse(`${prefix}${line}`)).toEqual(expected);
    expect(parse(`${prefix}${line.replace(id, '<launch-id>')}`)).toBeUndefined();
  },
);
