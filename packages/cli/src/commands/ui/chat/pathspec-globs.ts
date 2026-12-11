/**
 * A git pathspec's magic and its glob, read as wildmatch reads them, into tokens a matcher can
 * walk: a literal character, any character, a bracket expression and a star. Each pattern is read
 * two ways: `\` a separator (Git for Windows) or `\` wildmatch's escape (Linux and macOS). Plain
 * Node only: the hook runs it.
 */

export type Token =
  | { kind: 'lit'; ch: string }
  | { kind: 'set'; test: (c: string) => boolean }
  | { kind: 'star'; slash: boolean };
export interface Magic {
  top: boolean;
  glob: boolean;
  literal: boolean;
  exclude: boolean;
}

/** `:(top,glob)x`, `:/x`, `:!x`; undefined when the magic can't be read. */
export function magicOf(word: string): { magic: Magic; pattern: string } | undefined {
  const magic: Magic = { top: false, glob: false, literal: false, exclude: false };
  if (!word.startsWith(':')) return { magic, pattern: word };
  if (word.startsWith(':(')) {
    const close = word.indexOf(')');
    if (close < 0) return;
    for (const item of word.slice(2, close).split(',')) {
      const name = item.trim().toLowerCase();
      if (name === 'top') magic.top = true;
      else if (name === 'glob') magic.glob = true;
      else if (name === 'literal') magic.literal = true;
      else if (name === 'exclude') magic.exclude = true;
      else if (name !== 'icase' && !name.startsWith('attr:')) return;
    }
    return { magic, pattern: word.slice(close + 1) };
  }
  let at = 1;
  for (; at < word.length; at++) {
    const c = word[at] as string;
    if (c === '/') magic.top = true;
    else if (c === '!' || c === '^') magic.exclude = true;
    else break;
  }
  if (word[at] === ':') at++;
  return { magic, pattern: word.slice(at) };
}

// POSIX classes, any case (Git for Windows folds case); `/` is punctuation.
const POSIX: Record<string, RegExp> = {
  alnum: /[a-z0-9]/i,
  alpha: /[a-z]/i,
  lower: /[a-z]/i,
  upper: /[a-z]/i,
  digit: /[0-9]/,
  xdigit: /[0-9a-f]/i,
  space: /\s/,
  blank: /[ \t]/,
  punct: /[!-/:-@[-`{-~]/,
  graph: /[!-~]/,
  print: /[ -~]/,
  cntrl: /(?!)/, // no path holds a control character
};
const ANY = () => true;

/**
 * A bracket expression from `at`, as wildmatch reads it (`[!…]`, `[^…]`, `[]a]`, ranges,
 * `[[:alpha:]]`): its test and where it ends; undefined when it can't be read.
 */
function bracketAt(pattern: string, at: number, escaped: boolean) {
  let index = at + 1;
  const negated = pattern[index] === '!' || pattern[index] === '^';
  if (negated) index++;
  const tests: ((c: string) => boolean)[] = [];
  let unknown = false;
  const char = (i: number): [string, number] | undefined => {
    const c = pattern[i];
    if (c === undefined) return;
    if (c === '\\' && escaped)
      return pattern[i + 1] === undefined ? undefined : [pattern[i + 1] as string, i + 1];
    return [c === '\\' ? '/' : c, i];
  };
  for (let first = true; ; first = false) {
    if (index >= pattern.length) return;
    if (pattern[index] === ']' && !first) break;
    if (pattern.startsWith('[:', index)) {
      const close = pattern.indexOf(':]', index + 2);
      if (close < 0) return;
      const posix = POSIX[pattern.slice(index + 2, close)];
      // A class wildmatch doesn't know: the bracket could match anything.
      if (!posix) unknown = true;
      else tests.push((c) => posix.test(c));
      index = close + 2;
      continue;
    }
    const low = char(index);
    if (!low) return;
    index = low[1] + 1;
    const high = pattern[index] === '-' && pattern[index + 1] !== ']' ? char(index + 1) : undefined;
    if (high) index = high[1] + 1;
    const [from, to] = [low[0], high ? high[0] : low[0]];
    tests.push((c) => [c, c.toLowerCase(), c.toUpperCase()].some((x) => x >= from && x <= to));
  }
  const test = (c: string) => unknown || negated !== tests.some((one) => one(c));
  return { test, end: index };
}

/** A pattern's tokens, `\` read as a separator or, with `escaped`, as wildmatch's escape. */
export function tokensOf(pattern: string, magic: Magic, escaped: boolean): Token[] {
  const tokens: Token[] = [];
  const literal = (ch: string) =>
    tokens.push({ kind: 'lit', ch: ch === '\\' && !escaped ? '/' : ch.toLowerCase() });
  for (let at = 0; at < pattern.length; at++) {
    const c = pattern[at] as string;
    if (magic.literal) literal(c);
    else if (c === '\\' && escaped && at + 1 < pattern.length) literal(pattern[++at] as string);
    else if (c === '*') {
      let end = at;
      while (pattern[end + 1] === '*') end++;
      tokens.push({ kind: 'star', slash: !magic.glob || end > at });
      at = end;
    } else if (c === '?') tokens.push({ kind: 'set', test: (x) => !magic.glob || x !== '/' });
    else if (c === '[') {
      // A bracket that can't be read matches any character, `/` included.
      const found = bracketAt(pattern, at, escaped);
      const test = found ? found.test : ANY;
      tokens.push({ kind: 'set', test: (x) => test(x) && !(magic.glob && x === '/') });
      if (found) at = found.end;
    } else literal(c);
  }
  return tokens;
}

/** The literal folders before the first glob (`a/b/`), and the tokens after them. */
export function headOf(tokens: Token[]): { head: string; rest: Token[] } {
  let glob = tokens.findIndex((token) => token.kind !== 'lit');
  if (glob < 0) glob = tokens.length;
  let cut = 0;
  for (let index = 0; index < glob; index++)
    if ((tokens[index] as { ch: string }).ch === '/') cut = index + 1;
  const head = tokens.slice(0, cut).map((token) => (token as { ch: string }).ch);
  return { head: head.join(''), rest: tokens.slice(cut) };
}
