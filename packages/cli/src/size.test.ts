import { describe, expect, it } from 'vitest';
import { checkSizes, MAX_LINES, PENDING } from './commands/size.ts';

const lines = (n: number, first = '') => `${first}\n${'x\n'.repeat(n - 1)}`;

describe('ape size', () => {
  it('flags source files past the limit, and lists marked ones as waiting', () => {
    const report = checkSizes([
      { path: 'src/ok.ts', text: lines(MAX_LINES) },
      { path: 'src/big.tsx', text: lines(MAX_LINES + 1) },
      { path: 'src/marked.ts', text: lines(MAX_LINES + 50, `// ${PENDING}`) },
    ]);
    expect(report).toEqual({
      over: [`${MAX_LINES + 1} src/big.tsx`],
      pending: [`${MAX_LINES + 50} src/marked.ts`],
    });
  });

  it('leaves tests, data and non-code alone', () => {
    const big = lines(MAX_LINES * 2);
    const report = checkSizes(
      [
        'src/a.test.ts',
        'src/i18n/en.ts',
        'src/identity/locales/en.ts',
        'packages/tokens/src/themes/neutral.ts',
        'packages/ui/src/icons.ts',
        'src/strings.en.ts',
        'modules/x/migrations/0001-init.ts',
        'packages/cli/templates/product/apps/api/src/app.ts',
        'content/lessons/l1.json',
        'docs/ROADMAP.md',
      ].map((path) => ({ path, text: big })),
    );
    expect(report).toEqual({ over: [], pending: [] });
  });
});
