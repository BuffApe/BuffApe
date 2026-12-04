import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { checkSizes, MAX_LINES, PENDING, size } from './commands/size.ts';
import { docSizeWarnings, isProcessDoc } from './commands/size-docs.ts';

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

describe('ape size on process documents', () => {
  const kb = (n: number) => n * 1024;

  it('warns past each limit, and leaves smaller documents and other files alone', () => {
    const lines = docSizeWarnings([
      { path: 'design/critique.md', bytes: kb(41) },
      { path: 'plan/changes/C-012-inbox.md', bytes: kb(16) },
      { path: 'plan/changes/C-013-send.md', bytes: kb(15) },
      { path: 'design/DESIGN.md', bytes: kb(51) },
      { path: 'design/screens.md', bytes: kb(49) },
      { path: 'plan/brief.md', bytes: kb(60) },
      { path: 'apps/playground/plan/journeys.md', bytes: kb(51) },
      { path: 'docs/plans/big.md', bytes: kb(200) },
      { path: 'design/data.json', bytes: kb(200) },
    ]);
    expect(lines).toEqual([
      expect.stringMatching(
        /^Warning design\/critique\.md {2}41 KB, over about 40 KB: .*newest review/,
      ),
      expect.stringMatching(/^Warning plan\/changes\/C-012-inbox\.md {2}16 KB, over about 15 KB/),
      expect.stringMatching(/^Warning design\/DESIGN\.md {2}51 KB, over about 50 KB/),
      expect.stringMatching(/^Warning plan\/brief\.md {2}60 KB, over about 50 KB/),
      expect.stringMatching(/^Warning apps\/playground\/plan\/journeys\.md {2}51 KB/),
    ]);
    expect(isProcessDoc('docs/plans/big.md')).toBe(false);
  });

  it('prints the warning and keeps the exit code', () => {
    const root = mkdtempSync(join(tmpdir(), 'ape-size-'));
    const exitCode = process.exitCode;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubEnv('LC_ALL', 'en');
    try {
      execFileSync('git', ['init', '-q'], { cwd: root });
      mkdirSync(join(root, 'plan', 'changes'), { recursive: true });
      writeFileSync(join(root, 'plan', 'changes', 'C-001-big.md'), 'x'.repeat(kb(20)));
      writeFileSync(join(root, 'plan', 'brief.md'), 'A short brief.\n');
      size(root);
      expect(log.mock.calls.flat()).toEqual([
        expect.stringMatching(/^Warning plan\/changes\/C-001-big\.md {2}20 KB, over about 15 KB/),
      ]);
      expect(process.exitCode).toBe(exitCode);
    } finally {
      log.mockRestore();
      vi.unstubAllEnvs();
      process.exitCode = exitCode;
      rmSync(root, { recursive: true, force: true });
    }
  });
});
