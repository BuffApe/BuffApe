import { inProse, type Tokenized } from './milestone-tokens.ts';

/**
 * Forms that load or run code no import names, so the scan cannot follow what they reach: R2
 * refuses the file (`unread`). A direct `eval`, any other use of the name `eval` or `Function`
 * outside a string, either name as a string key (`globalThis['eval']`), a `.constructor(…)` call
 * or `.constructor.constructor` (a function's constructor is `Function`), the `vm` module in any
 * string, a created, member or bracket `require` and `createRequire`, the `module` loader and any
 * `process.dlopen` or `process.binding`, `importScripts`, a timer given a string, `.glob(…)`
 * (`import.meta.glob`, with or without variables: its pattern is never read), and a worker whose
 * source is anything but a literal `new URL('…', import.meta.url)`.
 *
 * STILL UNDECIDED (not refused here; docs/PROTOTYPE.md lists them too): a name built at run time
 * that reaches one of these (`globalThis['ev' + 'al']`, `window[name]`, `Reflect.get(globalThis, …)`),
 * code that a string, a blob or a page holds (a `<script>` the code writes into the page, `fetch`
 * of a served file, an `import()` inside a string a timer or the DOM runs), a Node builtin that
 * starts a program (`child_process`) or a thread, and a loader reached by a computed property of
 * a value that is not `module`. The stock toolchain scripts use `child_process`, so it is not refused.
 */
const ANYWHERE = new RegExp(
  [
    String.raw`\bcreateRequire\b`,
    String.raw`(?<!\.\.)\.\s*require\b(?![\w$])`,
    String.raw`\[\s*(['"\`])require\1\s*\]`,
    String.raw`\beval\s*\(`,
    String.raw`\bFunction\s*\(`,
    String.raw`(['"\`])(?:eval|Function)\2`,
    String.raw`(['"])(?:node:)?vm\3`,
    String.raw`\b(?:from|import|require)\s*\(?\s*(['"])(?:node:)?module\4`,
    String.raw`\.\s*constructor\s*(?:\(|\.\s*constructor\b)`,
    String.raw`\bprocess\s*\.\s*(?:dlopen|binding|_linkedBinding)\b`,
    String.raw`\bimportScripts\b`,
    String.raw`\bset(?:Timeout|Interval)\s*\(\s*['"\`]`,
    String.raw`\.glob(?:Eager)?\s*\(`,
    String.raw`\bnew\s+(?:Shared)?Worker\s*\(\s*(?!new\s+URL\b|\))`,
  ].join('|'),
);
/** The names that run code when used as values; a string or a comment may say them. */
const NAMES = /\b(?:eval|Function)\b/g;

/** Whether the code (comments blanked, `read.prose` its strings) holds one of these forms. */
export function hiddenLoad({ code, prose }: Tokenized): boolean {
  if (ANYWHERE.test(code)) return true;
  return [...code.matchAll(NAMES)].some((match) => !inProse(prose, match.index ?? 0));
}
