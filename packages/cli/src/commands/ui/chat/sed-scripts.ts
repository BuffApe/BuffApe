/**
 * How the approval limits read a `sed` part. sed opens every argument literally (files,
 * suffixes, scripts, `w` targets), so a glob character in a sed word stands for a folder only
 * when the shell expands it: unquoted and unescaped. A word that sed receives as one pure
 * substitution (one `s` command, any delimiter, flags only `g`, `i`, `I`, `p`, `m`, `M` and
 * digits; `--expression=` and one too) is inert as a script, a file or a BSD suffix, so in a
 * Bash part its quoted or escaped glob characters are read as plain characters
 * (`sed -i 's/\*\*x/y/' a.md`). Every other word is read as written, a part holding `$(`, a
 * backtick, `<(`, `>(` or `$'` is read as written, and folder names always count. An attached
 * `-i` suffix is a path, and an `s` command's `w` or `W` flag writes the file after it.
 * Plain Node only: the hook runs it.
 */
import { partWords, programName } from './command-parts.ts';

const SUBSTITUTION_FLAGS = /^[gIipmM0-9]*$/;
/** Stands for a quoted or escaped glob character: no pattern and no separator. */
const LITERAL_GLOB = '';
const GLOB = /[*?[\]]/;

/** What follows an `s` command's replacement (its flags, and anything after them); else nothing. */
export function substitutionRest(script: string): string | undefined {
  const delimiter = script[1];
  if (script[0] !== 's' || !delimiter || delimiter === '\\' || /\s/.test(delimiter)) return;
  let index = 2;
  for (let section = 0; section < 2; section++) {
    for (;;) {
      const char = script[index];
      if (char === undefined || char === '\n') return;
      index++;
      if (char === '\\') {
        if (script[index] === undefined) return;
        index++;
      } else if (char === delimiter) break;
    }
  }
  return script.slice(index);
}

/** One `s` command and nothing else: `s/a\*b/c/g`, `s|x|y|`. */
export const pureSubstitution = (script: string) =>
  SUBSTITUTION_FLAGS.test(substitutionRest(script) ?? '!');

const scriptOf = (word: string) => word.replace(/^(?:-[nErsuz]*e|--expression=)/, '');

/** A Bash part's text with each quoted or escaped glob character made plain; else nothing. */
export function quotedGlobsPlain(part: string): string | undefined {
  if (/\$\(|`|<\(|>\(|\$'/.test(part)) return;
  let text = '';
  let quote: string | undefined;
  for (let index = 0; index < part.length; index++) {
    const char = part[index] as string;
    const next = part[index + 1];
    if (char === '\\' && quote !== "'" && next !== undefined) {
      text += char + (GLOB.test(next) ? LITERAL_GLOB : next);
      index++;
    } else if (quote ? char === quote : char === "'" || char === '"') {
      quote = quote ? undefined : char;
      text += char;
    } else text += quote && GLOB.test(char) ? LITERAL_GLOB : char;
  }
  return text;
}

/**
 * A Bash `sed` part's words as its paths are read: a word sed receives as one pure
 * substitution has its quoted and escaped glob characters made plain; every other word is
 * `words` as given (read with `escaper`, as they were).
 */
export function sedPathWords(part: string, words: string[], at: number, escaper?: string) {
  if (programName(words[at] ?? '') !== 'sed') return words;
  const plainText = quotedGlobsPlain(part);
  if (plainText === undefined) return words;
  const received = partWords(part, '\\');
  const plain = partWords(plainText, escaper);
  if (received.length !== words.length || plain.length !== words.length) return words;
  return words.map((word, index) => {
    const sed = received[index] as string;
    const script = sed.startsWith('--expression=') ? scriptOf(sed) : sed;
    return pureSubstitution(script) ? (plain[index] as string) : word;
  });
}

/** A `sed` part writes through a script: an `s` command's `w` or `W` flag, a space or not. */
export const sedWritesFile = (words: string[]) =>
  words.some((word) => /[wW]/.test(substitutionRest(scriptOf(word)) ?? ''));

/** A `sed` part's attached `-i` suffixes, read as paths as `--in-place=` is (`-i'dir/*'`). */
export const sedSuffixes = (words: string[], at: number) =>
  programName(words[at] ?? '') === 'sed'
    ? words.slice(at + 1).flatMap((word) => /^-[nErsuz]*i(.+)$/.exec(word)?.[1] ?? [])
    : [];

/** What follows any `w` or `W` in a `sed` part's words, to its line's end: a file it may write. */
export function sedTargets(words: string[], at: number): string[] {
  if (programName(words[at] ?? '') !== 'sed') return [];
  return words.slice(at + 1).flatMap((word) => {
    if (word.startsWith('-') && !/^(?:-[nErsuz]*e.|--expression=)/.test(word)) return [];
    return [...scriptOf(word).matchAll(/[wW]([^\n]*)/g)].map((match) => (match[1] ?? '').trim());
  });
}
