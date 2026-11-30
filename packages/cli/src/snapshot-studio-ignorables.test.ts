import { expect, it } from 'vitest';
import { normalizeSnapshotText } from './commands/ui/snapshot-normalize.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import { snapshotRedactor } from './commands/ui/snapshot-redaction.ts';

const ignored =
  /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Variation_Selector}\p{Cc}]|\u115f|\u1160|\u3164|\uffa0|\u034f/u;
const characters = Array.from({ length: 0x110000 }, (_, point) =>
  String.fromCodePoint(point),
).filter((char) => ignored.test(char));
const redact = snapshotRedactor(['abcdefghi', 'abcdef', 'defghijkl', 'mnopqr']);

it('stage a walks every Unicode default-ignorable/format/selector/filler and C0/C1 control', () => {
  expect(characters).toContain('\u034f');
  expect(characters).toContain('\ufe0f');
  expect(characters).toContain('\u115f');
  for (const char of characters) {
    // Newlines stay separators; merged-span redaction also covers wrapped values.
    const value = `abc${char}defghijklmnopqr`;
    expect(redact(value), `U+${char.codePointAt(0)?.toString(16)}`).toBe('[redacted]');
    const diagnostics = snapshotFailure(
      '/product',
      [
        { path: `src/${value}.tsx`, line: 12, message: 'Fix label' },
        { path: 'src/view.tsx', line: 13, message: value },
        { detail: `src/${value}.tsx:14  ${value}` },
      ],
      { redact },
    );
    expect(diagnostics.findings, `U+${char.codePointAt(0)?.toString(16)}`).toEqual([
      { path: 'src/[redacted].tsx', line: 12, message: 'Fix label' },
      { path: 'src/view.tsx', line: 13, message: '[redacted]' },
      { path: 'src/[redacted].tsx', line: 14, message: '[redacted]' },
    ]);
  }
});

it('strips before compatibility normalization, including percent-decoded characters', () => {
  for (const char of characters.filter((c) => !/\r|\n/u.test(c))) {
    expect(normalizeSnapshotText(`ab${char}cd`)).toBe('abcd');
    expect(normalizeSnapshotText(`ab${encodeURIComponent(char)}cd`)).toBe('abcd');
  }
  expect(normalizeSnapshotText('attribute (required) needs a label; acci\u00f3n')).toBe(
    'attribute (required) needs a label; acci\u00f3n',
  );
});

it.each([
  '\u009b31m',
  '\u009dtitle\u0007',
  '\u001b[\u034f31m',
  '\u001b[3\ufe0f1m',
  '\u001b[3\u00001m',
  '\u001b]\u200dtitle\u0007',
])('strips repaired and C1 ANSI sequences (%j) before whole-secret redaction', (sequence) => {
  expect(redact(`abc${sequence}defghi`)).toBe('[redacted]');
  expect(
    snapshotFailure(
      '/product',
      [{ path: `src/abc${sequence}defghi.tsx`, line: 12, message: `abc${sequence}defghi` }],
      { redact },
    ).findings,
  ).toEqual([{ path: 'src/[redacted].tsx', line: 12, message: '[redacted]' }]);
});
