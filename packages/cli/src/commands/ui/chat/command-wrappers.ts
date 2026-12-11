/**
 * The commands a part hands to another shell: `sh -c '…'`, `bash -lc "…"`, `cmd /c …`,
 * `powershell -Command …` (or `-EncodedCommand`, or a bare command), `pwsh -c …`, `eval …` and
 * `iex …` (`Invoke-Expression`),
 * found anywhere in the part, so `pnpm exec sh -c "…"` and `env X=1 bash -c …` count too. The
 * limits check each one with the same rules (limits.ts). Plain Node only: the hook runs it.
 */
import { programName, type Shell } from './command-parts.ts';

export interface Wrapped {
  script: string;
  shell: Shell;
}

export const POSIX = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish']);
export const POWERSHELL = new Set(['powershell', 'pwsh']);
// PowerShell options that take a value, by their shortest accepted names.
const VALUED = [
  'executionpolicy',
  'ep',
  'windowstyle',
  'workingdirectory',
  'wd',
  'configurationname',
  'outputformat',
  'inputformat',
  'settingsfile',
  'custompipename',
  'psconsolefile',
  'version',
];

/** `sh`'s script: the first word after its options, when one of them is `-c` (`-lc`, `-ec`…). */
export function posixScript(words: string[], from: number): string | undefined {
  let command = false;
  for (let index = from; index < words.length; index++) {
    const word = words[index] as string;
    if (/^[-+][oO]$/.test(word)) index++;
    else if (/^-[A-Za-z]*c[A-Za-z]*$/.test(word)) command = true;
    else if (!/^[-+]/.test(word)) return command ? word : undefined;
  }
}

const decoded = (text: string | undefined) => {
  try {
    return text ? Buffer.from(text, 'base64').toString('utf16le') : undefined;
  } catch {
    return undefined;
  }
};

/** PowerShell's command: after `-Command` (or any prefix), `-EncodedCommand`, or bare words. */
export function powershellScript(words: string[], from: number): string | undefined {
  for (let index = from; index < words.length; index++) {
    const word = words[index] as string;
    if (!/^[-/]/.test(word)) return words.slice(index).join(' ');
    const name = word.replace(/^[-/]+/, '').toLowerCase();
    if (!name) return words.slice(index + 1).join(' ');
    if ('command'.startsWith(name)) return words.slice(index + 1).join(' ');
    if (name === 'e' || name === 'ec' || (name.length > 1 && 'encodedcommand'.startsWith(name)))
      return decoded(words[index + 1]);
    if ('file'.startsWith(name)) return undefined;
    if (VALUED.some((option) => option.startsWith(name) && name.length > 1)) index++;
  }
}

export const EXPRESSIONS = new Set(['iex', 'invoke-expression']);

/** Every script the part's words hand to another shell; past `cap` of them, one more and stop. */
export function wrappedScripts(words: string[], cap = Number.POSITIVE_INFINITY): Wrapped[] {
  const found: Wrapped[] = [];
  for (let index = 0; index < words.length && found.length <= cap; index++) {
    const name = programName(words[index] as string);
    let script: string | undefined;
    let shell: Shell = 'bash';
    if (POSIX.has(name)) script = posixScript(words, index + 1);
    else if (name === 'eval') script = words.slice(index + 1).join(' ');
    else if (EXPRESSIONS.has(name)) {
      script = words
        .slice(index + 1)
        .filter((value) => !/^-command$/i.test(value))
        .join(' ');
      shell = 'powershell';
    } else if (name === 'cmd') {
      // Git Bash writes `/c` as `//c`, or it would turn it into a path.
      const flag = words.findIndex((value, at) => at > index && /^\/\/?[ck]$/i.test(value));
      if (flag > 0) {
        script = words.slice(flag + 1).join(' ');
        shell = 'cmd';
      }
    } else if (POWERSHELL.has(name)) {
      script = powershellScript(words, index + 1);
      shell = 'powershell';
    }
    if (script?.trim()) found.push({ script, shell });
  }
  return found;
}
