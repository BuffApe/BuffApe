import { afterEach, expect, it } from 'vitest';
import { runChecks } from './commands/change-checks.ts';
import { readChanges } from './commands/change-file.ts';
import { Runner } from './commands/ui/runner.ts';
import { child, clearProducts, product, put, sentinel } from './test/change-environment-fixture.ts';
import { snapshotRunView } from './test/snapshot-diagnostics.ts';

afterEach(clearProducts);

it('keeps each failed command’s redacted tail when a passing command prints 80 later lines', async () => {
  const { root, tree } = product();
  put(
    root,
    'fail-a.cjs',
    "for(let i=0;i<80;i++) console.error('old-A-'+i); console.error('error-A'); console.error(process.env.FU28_SECRET); process.exit(1);",
  );
  put(root, 'pass.cjs', "for(let i=0;i<80;i++) console.log('passing-B-'+i);");
  put(root, 'fail-c.cjs', "console.error('error-C'); process.exit(2);");
  const change = (await readChanges(tree)).changes[0];
  if (!change) throw new Error('fixture');
  change.doneWhen = ['node fail-a.cjs', 'node pass.cjs', 'node fail-c.cjs'];
  const checks = await runChecks(change, root, true);
  expect(checks[0]).toMatchObject({
    ok: false,
    exitCode: 1,
    output: expect.stringContaining('error-A'),
  });
  expect(checks[0]?.output).toContain('[redacted]');
  expect(checks[0]?.output).not.toContain('old-A-0\n');
  expect(checks[0]?.output).not.toContain('passing-B');
  expect(checks[1]).toMatchObject({ ok: true, exitCode: 0 });
  expect(checks[1]?.output).toBeUndefined();
  expect(checks[2]?.output).toBe('error-C');
  const process = child();
  const runner = new Runner(tree, () => process);
  runner.run('change:C-001', { program: 'pnpm', args: ['test'], json: true });
  process.stderr?.emit('data', Array.from({ length: 80 }, (_, i) => `passing-B-${i}\n`).join(''));
  process.stdout?.emit('data', JSON.stringify({ ok: false, checks }));
  process.emit('close', 1);
  const stored = runner.all()['change:C-001'];
  expect(stored).not.toHaveProperty('output');
  const report = snapshotRunView(stored);
  expect(report?.state).toBe('failed');
  expect(report?.output).toContain('$ node fail-a.cjs\n');
  expect(report?.output).toContain('error-A');
  expect(report?.output).toContain('$ node fail-c.cjs\nerror-C');
  expect(JSON.stringify(checks)).not.toContain(sentinel);
  expect(report?.output).not.toContain(sentinel);
}, 30_000);
