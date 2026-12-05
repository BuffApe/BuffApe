/**
 * `hardening` in `buffcore.config.ts`: a product that holds a secret in a process's memory for a
 * moment can ask that nobody attach a debugger to its server and processes or make them write
 * their memory to a file (a heap snapshot, a report, a core dump). Off by default, except the
 * core-file limit of 0 that production and staging compose files carry unless turned off.
 */
export interface Hardening {
  /**
   * Default `false`. On: the API and each declared Node process refuse to start when Node's
   * debugging or dump options reach them, on the command line or in `NODE_OPTIONS`
   * (`DEBUG_OPTION`). `ape dev` and `ape server setup` refuse them before starting anything, since
   * `--inspect-brk` and `--inspect-wait` pause Node before any code runs.
   */
  refuseDebugOptions?: boolean;
  /**
   * Default `false`: on a server, the API and each declared process run with a core-file limit
   * of 0, so a crash writes no core dump of its memory. `true` keeps Docker's default, for a
   * product that needs core files.
   */
  coreDumps?: boolean;
}

/**
 * Node's options that attach a debugger or write the process's memory or state to a file:
 * `--inspect*` (`--inspect-brk`, `--inspect-wait`, `--inspect-port`), `--debug-port`, the heap
 * snapshot ones, `--diagnostic-dir` and `--report-*`. Node reads `_` as `-` in an option's name.
 */
export const DEBUG_OPTION =
  /^--(inspect[a-z-]*|debug-port|heap-?snapshot[a-z-]*|diagnostic-dir|report-[a-z-]+)(=.*)?$/;

/** The option's name with Node's `_` read as `-`, its value left as it is. */
const named = (arg: string) => arg.replace(/^[^=]+/, (name) => name.replaceAll('_', '-'));

/**
 * The words of a `NODE_OPTIONS` value, split on spaces and kept as they are. Node reads `"`
 * anywhere in a word as a quote and `\` as an escape (`--in"spect"` is `--inspect`), so a word
 * holding either is refused whole (`debugOptionsIn`) rather than parsed a second way here.
 */
export const nodeOptionsWords = (value: string | undefined): string[] =>
  (value ?? '').split(SPACES).filter(Boolean);

const SPACES = /\s+/;

/** A `NODE_OPTIONS` word Node would read differently from how it is written. */
const QUOTED = /["\\]/;

/**
 * The debugging and dump options among Node's arguments and a `NODE_OPTIONS` value, and any
 * `NODE_OPTIONS` word with a quote or a backslash (it may spell one).
 */
export function debugOptionsIn(args: readonly string[], nodeOptions?: string): string[] {
  const words = nodeOptionsWords(nodeOptions);
  return [
    ...args.filter((arg) => DEBUG_OPTION.test(named(arg))),
    ...words.filter((word) => QUOTED.test(word) || DEBUG_OPTION.test(named(word))),
  ];
}

/** Why a process refuses to start, naming what it was given. */
export const refusedMessage = (found: readonly string[]) =>
  `buffcore.config.ts turns hardening.refuseDebugOptions on, so this process does not start with Node's debugging or dump options, or a NODE_OPTIONS word with a quote or a backslash (${found.join(', ')}). Remove them from the command line and NODE_OPTIONS.`;

/**
 * The module the API and each declared Node process import before their entry
 * (`node --import=<this> <entry>`): it needs no file and no package, so the same text works in
 * any image. It exits 1 with `refusedMessage` when its command line or `NODE_OPTIONS` carries a
 * debugging or dump option (or a quoted word), and when one is on all the same: the inspector
 * listening, or a report set to be written. Otherwise it does nothing and the entry runs.
 */
export function refuseDebugImport(): string {
  const code = [
    `import{url}from'node:inspector';`,
    `const o=${DEBUG_OPTION};const q=${QUOTED};`,
    `const n=(a)=>a.replace(/^[^=]+/,(s)=>s.replaceAll('_','-'));`,
    `const w=(process.env.NODE_OPTIONS??'').split(${SPACES}).filter(Boolean);`,
    `const f=[...process.execArgv.filter((a)=>o.test(n(a))),...w.filter((a)=>q.test(a)||o.test(n(a)))];`,
    `const r=process.report??{};`,
    `if(url())f.push('inspector '+url());`,
    `for(const k of['reportOnSignal','reportOnFatalError','reportOnUncaughtException'])if(r[k])f.push('process.report.'+k);`,
    `if(r.directory)f.push('process.report.directory');`,
    `if(f.length){console.error(${JSON.stringify(refusedMessage(['%s']))}.replace('%s',f.join(', ')));process.exit(1);}`,
  ].join('');
  return `data:text/javascript,${encodeURIComponent(code)}`;
}

/**
 * What a start (`ape dev`, `ape server setup`) refuses before starting anything when the product
 * turns `refuseDebugOptions` on: the debugging and dump options in a `NODE_OPTIONS` it would
 * pass on (the shell's, a settings file's), since Node reads it before any code runs. The caller
 * says so in its own words.
 */
export function debugStartOptions(
  hardening: Hardening | undefined,
  nodeOptions: readonly (string | undefined)[],
): string[] {
  if (hardening?.refuseDebugOptions !== true) return [];
  return nodeOptions.flatMap((value) => debugOptionsIn([], value));
}
