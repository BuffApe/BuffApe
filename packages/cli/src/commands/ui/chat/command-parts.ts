/**
 * A shell command read the way the limits and the permission card need it: its parts (what runs
 * between pipes, `;`, `&&`, `||`, `&`, new lines, subshells and command substitutions) and each
 * part's words. Over-splitting is safe here: every part is checked, so a missed separator could
 * only hide a part, never add one. A line continuation joins its lines first; a redirection
 * (`2>&1`, `>&2`, `&>`) stays in its part; a here-document's body is data, not a command, unless
 * it can run a substitution.
 */
export type Shell = 'bash' | 'powershell' | 'cmd';

/** Each shell's escape character: it also joins a line ending in it to the next. */
export const ESCAPE: Record<Shell, string> = { bash: '\\', powershell: '`', cmd: '^' };

/**
 * What reading a command could not follow, so the limits ask the person instead of trusting the
 * parse: too much work (`budget`), a here-document whose end line never comes (`heredoc`), a shell
 * or interpreter fed its script on standard input (`stdin`), or text run as a command (`expression`).
 */
export type Unsure = 'budget' | 'heredoc' | 'stdin' | 'expression';
/** A tally the limits share across one call's reading: characters parsed, and what was unsure. */
export interface Reading {
  steps: number;
  unsure?: Unsure;
  /** Each ended here-document body that is only text: the text read, where it starts and ends. */
  bodies?: [string, number, number][];
}

interface Frame {
  text: string;
  quote?: "'" | '"';
  /** What closes this frame: `)` for `$(…)`, a backtick for a Bash backtick substitution. */
  closer?: string;
  depth: number;
  /** `$((…))`: arithmetic, where `<<` is a shift, not a here-document. */
  arithmetic?: boolean;
}

interface Heredoc {
  word: string;
  strip: boolean;
  expand: boolean;
  /** Its part's program only prints or writes it (`cat`, `tee`): the body is a file's words. */
  text?: boolean;
}

/** The programs whose here-document is only text they print or write. */
const TEXT_PROGRAMS = new Set(['cat', 'tee']);

/**
 * A here-document's operator at `index` (just past `<<`): its word as Bash reads it, quotes and
 * backslashes removed (`E"OF"` and `E\OF` are `EOF`), and where the word ends. Any quoting makes
 * the body plain text.
 */
function heredocWord(command: string, index: number): { doc: Heredoc; end: number } | undefined {
  let at = index;
  const strip = command[at] === '-';
  if (strip) at++;
  while (command[at] === ' ' || command[at] === '\t') at++;
  let word = '';
  let quoted = false;
  for (; at < command.length; at++) {
    const char = command[at] as string;
    if (char === "'" || char === '"') {
      const close = command.indexOf(char, at + 1);
      if (close < 0) return undefined;
      word += command.slice(at + 1, close);
      quoted = true;
      at = close;
    } else if (char === '\\' && at + 1 < command.length) {
      word += command[++at];
      quoted = true;
    } else if (/[\s;|&<>()`]/.test(char)) break;
    else word += char;
  }
  if (!word && !quoted) return undefined;
  return { doc: { word, strip, expand: !quoted }, end: at };
}

/**
 * Skips the bodies after a line's here-documents; returns the index of their last line's end. A
 * body whose end line never comes swallows the rest of the command, so the reading marks it.
 */
function skipBodies(
  command: string,
  from: number,
  docs: Heredoc[],
  parts: string[],
  reading?: Reading,
): number {
  let at = from;
  for (const doc of docs) {
    const body: string[] = [];
    const start = at;
    let ended = false;
    let close = at;
    while (at < command.length) {
      const end = command.indexOf('\n', at + 1);
      close = at + 1;
      const line = command.slice(at + 1, end < 0 ? command.length : end).replace(/\r$/, '');
      at = end < 0 ? command.length : end;
      ended = (doc.strip ? line.replace(/^\t+/, '') : line) === doc.word;
      if (ended) break;
      body.push(line);
    }
    if (!ended && reading) reading.unsure ??= 'heredoc';
    // An unquoted word lets the body run `$(…)` and backticks: check the body as commands then.
    // An escaped one (`\``, `\$(`) is plain text there, as Bash reads it.
    const text = body.join('\n');
    const live = text.replace(/\\[\\`$]/g, '');
    if (doc.expand && /`|\$\(/.test(live)) parts.push(...commandParts(text, 'bash', reading));
    else if (ended && doc.text) reading?.bodies?.push([command, start + 1, close]);
  }
  return at;
}

/**
 * A Bash command without the here-document bodies that are only text: given to `cat` or `tee`,
 * which print or write them, with no `$(…)` or backtick that runs. They are a file's words (or a
 * commit message), which the text fallbacks never read as commands. A body that never ends, runs
 * something, or goes to any other program (`. /dev/stdin`, `xargs`, a shell) stays.
 */
export function withoutBodies(command: string, shell: Shell): string {
  if (shell !== 'bash' || !command.includes('<<')) return command;
  const reading: Reading = { steps: 0, bodies: [] };
  commandParts(command, shell, reading);
  let text = command;
  for (const [of, from, to] of (reading.bodies ?? []).reverse())
    if (of === command) text = text.slice(0, from) + text.slice(to);
  return text;
}

export function commandParts(command: string, shell: Shell = 'bash', reading?: Reading): string[] {
  if (reading) reading.steps += command.length;
  const parts: string[] = [];
  const escaper = ESCAPE[shell];
  const stack: Frame[] = [{ text: '', depth: 0 }];
  let frame = stack[0] as Frame;
  let docs: Heredoc[] = [];
  const cut = () => {
    if (frame.text.trim()) parts.push(frame.text.trim());
    frame.text = '';
  };
  const open = (closer: string, arithmetic = false) => {
    frame.text += '$(…)';
    frame = { text: '', closer, depth: 0, arithmetic };
    stack.push(frame);
  };
  const close = () => {
    cut();
    stack.pop();
    frame = stack.at(-1) as Frame;
  };
  for (let index = 0; index < command.length; index++) {
    const char = command[index] as string;
    const next = command[index + 1];
    if (frame.quote === "'") {
      if (char === "'") frame.quote = undefined;
      frame.text += char;
      continue;
    }
    if (char === escaper && next !== undefined && (shell !== 'cmd' || !frame.quote)) {
      const crlf = next === '\r' && command[index + 2] === '\n';
      if (next === '\n' || crlf) index += crlf ? 2 : 1;
      else frame.text += char + command[++index];
      continue;
    }
    // Command substitution runs inside double quotes too.
    if (shell === 'bash' && char === '`') {
      if (frame.closer === '`') close();
      else open('`');
      continue;
    }
    if (shell !== 'cmd' && char === '$' && next === '(') {
      open(')', command[index + 2] === '(');
      index++;
      continue;
    }
    if (frame.quote === '"') {
      if (char === '"') frame.quote = undefined;
      frame.text += char;
      continue;
    }
    if (char === "'" || char === '"') {
      if (char === '"' || shell !== 'cmd') frame.quote = char;
      frame.text += char;
      continue;
    }
    const shift = frame.arithmetic || command[index + 2] === '<';
    if (shell === 'bash' && char === '<' && next === '<' && !shift) {
      const found = heredocWord(command, index + 2);
      if (found) {
        const program = programName(/^\s*(\S+)/.exec(frame.text)?.[1] ?? '');
        docs.push({ ...found.doc, text: TEXT_PROGRAMS.has(program) });
        frame.text += command.slice(index, found.end);
        index = found.end - 1;
        continue;
      }
    }
    const last = frame.text.at(-1);
    const redirect =
      (char === '&' && (last === '>' || last === '<' || next === '>')) ||
      (char === '|' && last === '>');
    if (redirect) frame.text += char;
    else if (char === '\n') {
      cut();
      if (docs.length) index = skipBodies(command, index, docs, parts, reading) - 1;
      docs = [];
    } else if (char === ')' && frame.closer === ')' && !frame.depth) close();
    else if ('|&;\r()'.includes(char)) {
      if (frame.closer === ')') frame.depth += char === '(' ? 1 : char === ')' ? -1 : 0;
      cut();
    } else frame.text += char;
  }
  while (stack.length > 1) close();
  cut();
  return parts;
}

/**
 * A part's words, quotes removed; a quoted word keeps its spaces. With the shell's escape
 * character, an escaped character stands for itself (`p\ush` is `push`); without it, every
 * character is kept as written, which keeps a Windows path's backslashes.
 */
export function partWords(part: string, escaper?: string): string[] {
  const words: string[] = [];
  let word = '';
  let quote: string | undefined;
  let started = false;
  for (let index = 0; index < part.length; index++) {
    const char = part[index] as string;
    const next = part[index + 1];
    if (escaper && char === escaper && next !== undefined && quote !== "'") {
      // Bash's backslash keeps its meaning inside double quotes only before $ ` " \.
      if (quote !== '"' || escaper !== '\\' || '$`"\\'.includes(next)) {
        word += next;
        index++;
        started = true;
        continue;
      }
    }
    if (quote) {
      if (char === quote) quote = undefined;
      else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started || word) words.push(word);
      word = '';
      started = false;
    } else word += char;
  }
  if (started || word) words.push(word);
  return words;
}

/** The program a word names, without its folder or a Windows extension, in lower case. */
export const programName = (word: string) =>
  (word.split(/[\\/]/).at(-1) ?? '').toLowerCase().replace(/\.(?:exe|cmd|bat|ps1|mjs|js)$/, '');

/** The part's program: its first word after any `NAME=value` settings. */
export function partProgram(part: string): string {
  const words = partWords(part);
  return words.find((word) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) ?? words[0] ?? part;
}
