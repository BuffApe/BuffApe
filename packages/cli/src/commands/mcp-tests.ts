import { spawnSync } from 'node:child_process';

export type TestRunner = (pkg: string, cwd: string) => { status: number | null; output: string };

/** `pnpm --filter <package> test`: the package's own test script, with its coverage floors. */
const pnpmTest: TestRunner = (pkg, cwd) => {
  // One command line (`runTests` only passes a checked package name): pnpm is a shell script on Windows.
  const result = spawnSync(`pnpm --filter ${pkg} test`, {
    cwd,
    encoding: 'utf8',
    shell: true,
    timeout: 600_000,
  });
  return { status: result.status, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` };
};

const SUMMARY = /^\s*(Test Files|Tests)\s|^\s*(FAIL|×)\s|ERROR: Coverage/;

/** Run one package's tests by name (`@buffcore/server`, `playground`) and say how it went. */
export function runTests(pkg: string, cwd: string, run: TestRunner = pnpmTest): string {
  if (!/^[@\w./*-]+$/.test(pkg)) return `Not a package name: ${pkg}`;
  const { status, output } = run(pkg, cwd);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: colors in the runner's output
  const clean = output.replace(/\x1b\[[0-9;]*m/g, '');
  if (/No projects matched/i.test(clean))
    return `No package named ${pkg}. Use a name from a package.json, e.g. @buffcore/server or playground.`;
  const lines = clean.split('\n').filter((line) => SUMMARY.test(line));
  const result = `${pkg}: ${status === 0 ? 'passed' : 'failed'}`;
  if (status === 0 || lines.length)
    return [result, ...lines.slice(0, 30).map((l) => l.trim())].join('\n');
  return `${result}\n${clean.trim().slice(-3000)}`;
}
