import { readFileSync } from 'node:fs';

export const starter = readFileSync(
  new URL('../../templates/product/plan/structure.md', import.meta.url),
  'utf8',
);
export const table = starter.split('Sign-in:')[0]?.trimEnd() ?? '';
export const note = 'Phone: tabs; wider: rail.';
export const validStructures = [
  ['starter', starter],
  ['Spanish note', `${table}\nTel\u00e9fono: pesta\u00f1as; pantallas anchas: barra lateral.`],
  ['Unicode note', `${table}\n\u8fd4\u56de\u4e3b\u5c4f\u5e55\u3002`],
  ['bullet note', `${table}\n- Detail returns to Home.`],
  ['star bullet', `${table}\n* Detail returns to Home.`],
  ['title lines and blanks', `\n# Product structure\n\n${starter}\n`],
  ['no title', `${table.split('\n').slice(1).join('\n')}\n${note}`],
  ['blank before notes', `${table}\n\n${note}\n\n`],
  ['digits and punctuation', `${table}\n123, 456.`],
  ['numbered note', `${table}\n1. Detail returns to Home.`],
  ['one pipe', `${table}\nPhone: Home | Settings.`],
  ['CRLF', starter.replace(/\r?\n/g, '\r\n')],
  ['CR-only', starter.replace(/\r?\n/g, '\r')],
  ['BOM', `\uFEFF${starter}`],
] as const;

const onlyNotes = [
  '---',
  '***',
  '___',
  '-',
  '>',
  '<br>',
  '</div>',
  '<pre>',
  '</pre>',
  '    Indented note.',
  '\tIndented note.',
  ' Plain note.',
  '## Notes',
  '# Notes',
  '```',
  '~~~',
  'Phone: Home | Settings | More.',
  'Phone: <br> tabs.',
  'Phone: </div> rail.',
  'Phone: <!-- comment --> rail.',
  '12, .',
  'Go!',
  '- Go!',
  '* 12.',
  '+ Plain bullet.',
];
export const unsupportedSeparators = [
  ['NEL', '\u0085'],
  ['line separator', '\u2028'],
  ['paragraph separator', '\u2029'],
  ['form feed', '\f'],
  ['vertical tab', '\v'],
  ['NUL', '\0'],
] as const;
export const carriageReturnRefusals = ['# Notes', '===', '    Indented code', '~~~'].map(
  (line) => ({
    name: `CR hides ${JSON.stringify(line)}`,
    text: `${table}\nText\r${line}`,
    line: 7,
    excerpt: line.trim(),
  }),
);
export const refusedStructures = [
  ...carriageReturnRefusals,
  ...onlyNotes.map((line) => ({
    name: `only note ${JSON.stringify(line)}`,
    text: `${table}\n${line}`,
    line: 6,
    excerpt: line.trim(),
  })),
  ...['    ', '\t'].map((indent) => ({
    name: `${JSON.stringify(indent)} indented file`,
    text: starter
      .split(/\r?\n/)
      .map((line) => `${indent}${line}`)
      .join('\n'),
    line: 1,
    excerpt: '# App structure',
  })),
  ...['```', '~~~'].flatMap((fence) => [
    {
      name: `${fence} fenced table with notes`,
      text: `${fence}md\n${starter}\n${fence}`,
      line: 1,
      excerpt: `${fence}md`,
    },
    {
      name: `${fence} fenced table without notes`,
      text: `${fence}\n${table}\n${fence}`,
      line: 1,
      excerpt: fence,
    },
  ]),
  { name: 'pre wrapper', text: `<pre>\n${starter}\n</pre>`, line: 1, excerpt: '<pre>' },
  {
    name: 'closing pre after notes',
    text: `${starter.trimEnd()}\n</pre>`,
    line: 9,
    excerpt: '</pre>',
  },
  {
    name: 'orphan row',
    text: `${table}\nArchive | | members | app | no |\n${note}`,
    line: 6,
    excerpt: 'Archive | | members | app | no |',
  },
  {
    name: 'missing closing pipe',
    text: `${table}\n| Archive | / | members | app | no\n${note}`,
    line: 6,
    excerpt: '| Archive | / | members | app | no',
  },
  {
    name: 'second table',
    text: `${table}\n${note}\n| Section | First screen | Who | Place | Main |`,
    line: 7,
    excerpt: '| Section | First screen | Who | Place | Main |',
  },
  {
    name: 'blank inside table',
    text: `${table}\n\n| Archive | / | members | app | no |\n${note}`,
    line: 7,
    excerpt: '| Archive | / | members | app | no |',
  },
  { name: 'note before table', text: `${note}\n${starter}`, line: 1, excerpt: note },
  {
    name: 'comment before table',
    text: `<!-- hidden -->\n${starter}`,
    line: 1,
    excerpt: '<!-- hidden -->',
  },
  {
    name: 'comment inside table',
    text: starter.replace('| Home |', '<!-- hidden -->\n| Home |'),
    line: 4,
    excerpt: '<!-- hidden -->',
  },
  {
    name: 'comment after note',
    text: `${starter.trimEnd()}\n<!-- hidden -->`,
    line: 9,
    excerpt: '<!-- hidden -->',
  },
];
