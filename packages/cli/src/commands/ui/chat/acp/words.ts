/**
 * A command string's words, as `hidden.ts` checks them: split at white space, quotes and the
 * shell's operators (`cat ".env"` gives `.env`); and each token between white space and operators
 * read again as a shell would, so quoting can't hide a name (`".e"nv`, `'.e'nv`, `.e""nv`,
 * `` .e`nv ``, `$'\x2eenv'`). A token is read twice: with its quotes removed, `$'…'` decoded and
 * backticks (PowerShell's escape) dropped; and again with each backslash's next character taken as
 * it is (a POSIX shell's escape, which a Windows path's backslashes look like). Plain Node only.
 */

/** Where a command's words part: white space, quotes and the shell's operators. */
const WORD_BREAK = /[\s"'`=;|&<>(){},]+/;
/** Where a command's tokens part: white space and the shell's operators, never quotes. */
const TOKEN_BREAK = /[\s=;|&<>(){},]+/;

const ESCAPES: Record<string, string> = {
  a: '\x07',
  b: '\b',
  e: '\x1b',
  E: '\x1b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
};

const character = (code: number) => {
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
};

/** The body of a `$'…'` quote as bash reads it: `\xHH`, `\uHHHH`, octal and the usual escapes. */
const ansiC = (body: string) =>
  body.replace(
    /\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|[0-7]{1,3}|[\s\S])/g,
    (_, code: string) => {
      if (/^[xuU]./.test(code)) return character(Number.parseInt(code.slice(1), 16));
      if (/^[0-7]/.test(code)) return character(Number.parseInt(code, 8));
      return ESCAPES[code] ?? code;
    },
  );

/** A token with its quoting undone; with `escapes`, each backslash takes its next character. */
function unquoted(token: string, escapes: boolean): string {
  const plain = token
    .replace(/\$'((?:[^'\\]|\\[\s\S])*)'?/g, (_, body: string) => ansiC(body))
    .replace(/["'`]/g, '');
  return escapes ? plain.replace(/\\([\s\S])/g, '$1') : plain;
}

export interface CommandWords {
  /** Its words, and each token with its quotes removed: paths that may lie outside the root. */
  words: string[];
  /** Each token with backslash escapes taken too: read as a POSIX shell would. */
  escaped: string[];
}

/** A command string's words and its tokens read again without their quoting. */
export function commandWords(command: string): CommandWords {
  const words = command.split(WORD_BREAK).filter(Boolean);
  const seen = new Set(words);
  const escaped: string[] = [];
  for (const token of command.split(TOKEN_BREAK)) {
    const quoted = unquoted(token, false);
    if (quoted && !seen.has(quoted)) {
      seen.add(quoted);
      words.push(quoted);
    }
    const plain = unquoted(token, true);
    if (plain && !seen.has(plain)) {
      seen.add(plain);
      escaped.push(plain);
    }
  }
  return { words, escaped };
}
