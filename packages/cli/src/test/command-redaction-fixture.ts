export const redactionCases = [
  {
    name: 'two overlapping values',
    values: ['xxabcdef', 'cdefyyyy'],
    text: '<xxabcdefyyyy>',
    expected: '<[redacted]>',
  },
  {
    name: 'three overlapping values',
    values: ['xxabcdef', 'cdefyyyy', 'yyyyzzzz'],
    text: '<xxabcdefyyyyzzzz>',
    expected: '<[redacted]>',
  },
  {
    name: 'contained value',
    values: ['abcdef', 'xxabcdefyyyy'],
    text: '<xxabcdefyyyy>',
    expected: '<[redacted]>',
  },
  {
    name: 'shared start',
    values: ['abcdef', 'abcdefghij'],
    text: '<abcdefghij/abcdef>',
    expected: '<[redacted]/[redacted]>',
  },
  {
    name: 'equal values',
    values: ['abcdef', 'abcdef'],
    text: '<abcdef>',
    expected: '<[redacted]>',
  },
  // Adjacent occurrences form one merged span, just like overlapping occurrences.
  {
    name: 'adjacent values',
    values: ['abcdef', 'uvwxyz'],
    text: '<abcdefuvwxyz>',
    expected: '<[redacted]>',
  },
  {
    name: 'repeated value',
    values: ['abcdef'],
    text: '<abcdef/abcdef>',
    expected: '<[redacted]/[redacted]>',
  },
  { name: 'self overlap', values: ['ababab'], text: '<abababab>', expected: '<[redacted]>' },
  {
    name: 'short match inside a longer prefix',
    values: ['abcdefghijklmno', 'efghij'],
    text: '<abcdefghij>',
    expected: '<abcd[redacted]>',
  },
  {
    name: 'overlap ends at the held suffix',
    values: ['xxabcdef', 'cdefyyyy'],
    text: 'xxabcdefyyyy',
    expected: '[redacted]',
  },
  { name: 'no match', values: ['abcdef'], text: '<abcde/uvwxyz>', expected: '<abcde/uvwxyz>' },
  {
    name: 'whitespace-only values',
    values: ['      ', '\t \r\n \t'],
    text: '<      /\t \r\n \t>',
    expected: '<      /\t \r\n \t>',
  },
  {
    name: 'two-byte character',
    values: ['abcédef'],
    text: '<abcédef/é>',
    expected: '<[redacted]/é>',
  },
  {
    name: 'four-byte character',
    values: ['abc🐒def'],
    text: '<abc🐒def/🐒>',
    expected: '<[redacted]/🐒>',
  },
  {
    name: 'no hidden values',
    values: [],
    text: '<ordinary é🐒 text>',
    expected: '<ordinary é🐒 text>',
  },
];
