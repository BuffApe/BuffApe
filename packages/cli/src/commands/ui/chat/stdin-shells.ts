/**
 * A shell or interpreter that reads its script from standard input: `echo … | sh`, `bash <<'EOF'`,
 * `sh <<< '…'`, `python -`, `pwsh -Command -`, `cmd` with no `/c`. What it runs is data the limits
 * never see as a command, so the limits ask the person instead (limits.ts). Plain Node only: the
 * hook runs it.
 */

import { programName } from './command-parts.ts';
import { POSIX, POWERSHELL, posixScript, powershellScript } from './command-wrappers.ts';

const INTERPRETERS = new Set([
  ...POSIX,
  ...POWERSHELL,
  'cmd',
  'node',
  'deno',
  'bun',
  'python',
  'python3',
  'py',
  'perl',
  'ruby',
  'php',
  'lua',
]);
/** Words that run the next one as a program: `sudo sh`, `env X=1 bash`, `pnpm exec node`. */
const LEADERS = new Set([
  'sudo',
  'doas',
  'env',
  'nohup',
  'exec',
  'command',
  'builtin',
  'time',
  'nice',
  'ionice',
  'timeout',
  'stdbuf',
  'xargs',
  'npx',
  'pnpx',
  'bunx',
  'dlx',
  'pnpm',
  'npm',
  'yarn',
  '&',
  '.',
  'call',
]);

/** Each word may only lead the program: a setting, a leader, an option or a number. */
const leading = (word: string) =>
  /^[A-Za-z_][A-Za-z0-9_]*=/.test(word) ||
  LEADERS.has(programName(word)) ||
  word.startsWith('-') ||
  /^\d+$/.test(word);

/** The words after the program that are operands: no options, no redirections or their targets. */
function operands(rest: string[]): string[] {
  const found: string[] = [];
  for (let index = 0; index < rest.length; index++) {
    const word = rest[index] as string;
    if (/^\d*[<>]/.test(word) || /^&>/.test(word)) {
      if (/^\d*(?:[<>]{1,2}|>[&|]|&>{1,2})$/.test(word)) index++;
    } else if (!/^[-+]/.test(word) || word === '-') found.push(word);
  }
  return found;
}

function readsStdinFrom(name: string, rest: string[]): boolean {
  // A here-document, a here-string or `<`: its input is the script.
  if (rest.some((word) => word.startsWith('<'))) return true;
  // Asking for its version or help reads no script.
  if (rest.some((word) => /^(?:--version|--help|-[vVh?])$/.test(word))) return false;
  const given = operands(rest);
  if (given.includes('-')) return true;
  if (POSIX.has(name))
    return (
      rest.some((word) => /^-[A-Za-z]*s[A-Za-z]*$/.test(word)) ||
      (posixScript(rest, 0) === undefined && !given.length)
    );
  if (POWERSHELL.has(name)) {
    const script = powershellScript(rest, 0);
    if (script !== undefined) return !script.trim() || script.trim() === '-';
    return !rest.some((word) => /^[-/]f(?:i|il|ile)?$/i.test(word));
  }
  if (name === 'cmd') return !rest.some((word) => /^\/[ck]$/i.test(word));
  return !given.length;
}

/** Whether the part runs a shell or interpreter, as its program, that reads standard input. */
export function readsStdin(words: string[]): boolean {
  for (let index = 0; index < words.length; index++) {
    const name = programName(words[index] as string);
    if (INTERPRETERS.has(name) && readsStdinFrom(name, words.slice(index + 1))) return true;
    if (!leading(words[index] as string)) return false;
  }
  return false;
}
