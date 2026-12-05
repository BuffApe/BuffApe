import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { debugOptionsIn, debugStartOptions, refuseDebugImport } from './debug-options.ts';
import { defineProduct, type ProductConfig } from './product.ts';

/** Each option the request lists, as it would be given. */
const OPTIONS = [
  '--inspect',
  '--inspect=0',
  '--inspect-brk',
  '--inspect-brk=0',
  '--inspect-wait=127.0.0.1:0',
  '--inspect-port=0',
  '--debug-port=0',
  '--heap-snapshot-on-oom',
  '--heap-snapshot-near-heap-limit=2',
  '--heapsnapshot-signal=SIGUSR2',
  '--heap-snapshot-on-gc',
  '--diagnostic-dir=/tmp/d',
  '--report-on-signal',
  '--report-uncaught-exception',
  '--report-dir=/tmp/r',
  '--inspect_brk', // Node reads `_` as `-`
];
const on = { refuseDebugOptions: true };

describe("Node's debugging and dump options", () => {
  it.each(OPTIONS)('%s is found on the command line and in NODE_OPTIONS', (option) => {
    expect(debugOptionsIn([option])).toEqual([option]);
    expect(debugOptionsIn([], `--max-old-space-size=512 ${option}`)).toEqual([option]);
    expect(debugStartOptions(on, [option, undefined])).toEqual([option]);
  });

  it('leaves every other option alone, and nothing is refused with the setting off', () => {
    const clean = ['--import=tsx', '--max-old-space-size=512', '--enable-source-maps', '--report'];
    expect(debugOptionsIn(clean, '--import=tsx --conditions=dev')).toEqual([]);
    expect(debugStartOptions(on, ['--import=tsx', undefined])).toEqual([]);
    expect(debugStartOptions(undefined, ['--inspect-brk=0'])).toEqual([]);
    expect(debugStartOptions({ refuseDebugOptions: false }, ['--inspect'])).toEqual([]);
  });

  it('refuses a NODE_OPTIONS word with a quote or a backslash, which Node reads its own way', () => {
    const spelled = [
      '--in"spect"=127.0.0.1:0',
      '--report"-on-signal"',
      '"--inspect-brk"',
      String.raw`--inspec\t`,
    ];
    for (const word of spelled)
      expect(debugStartOptions(on, [`--enable-source-maps ${word}`])).toEqual([word]);
  });

  it('is a setting of true or false', () => {
    const product: ProductConfig = {
      name: 'shop',
      buffcore: '0.1.0',
      platforms: ['web'],
      locales: ['en'],
      features: [],
    };
    expect(() =>
      defineProduct({ ...product, hardening: { refuseDebugOptions: true } }),
    ).not.toThrow();
    expect(() =>
      defineProduct({ ...product, hardening: { coreDumps: 'yes' as unknown as boolean } }),
    ).toThrow('hardening.coreDumps is true or false');
  });
});

describe('the module imported before the entry, in a real node', () => {
  const run = (args: string[], nodeOptions?: string) =>
    spawnSync(
      process.execPath,
      [`--import=${refuseDebugImport()}`, ...args, '-e', "console.log('the entry ran')"],
      {
        encoding: 'utf8',
        env: { ...process.env, NODE_OPTIONS: nodeOptions ?? '' },
        timeout: 20_000,
      },
    );

  it('lets a clean start run its entry', () => {
    const result = run([]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('the entry ran');
  });

  it('refuses an option on the command line, and one in NODE_OPTIONS, before the entry', () => {
    for (const result of [
      run(['--diagnostic-dir=.']),
      run([], '--report-on-signal'),
      run([], '--inspect-port=0'),
      run([], '--in"spect"=127.0.0.1:0'),
      run([], '--report"-on-signal"'),
    ]) {
      expect(result.status).toBe(1);
      expect(result.stdout).not.toContain('the entry ran');
      expect(result.stderr).toMatch(/does not start with Node's debugging or dump options/);
    }
  });

  it('refuses the inspector and a report that are on all the same, whatever the spelling', () => {
    // The words are refused for their quotes; the guard names what Node turned on as well.
    expect(run([], '--in"spect"=127.0.0.1:0').stderr).toMatch(/inspector ws:\/\/127\.0\.0\.1:/);
    expect(run([], '--report"-on-signal"').stderr).toContain('process.report.reportOnSignal');
    expect(run(['--report-on-fatalerror']).stderr).toContain('process.report.reportOnFatalError');
  });
});
