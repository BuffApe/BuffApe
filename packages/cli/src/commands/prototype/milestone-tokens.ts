import { element } from './milestone-tokens-jsx.ts';

/**
 * The comments of one code file, found by a small tokenizer rather than a pattern: strings,
 * template literals with their `${…}` holes, regular expressions and, in a file that may hold JSX,
 * JSX text and attributes are read as what they are, so a `//` or `/*` inside them is no comment.
 * Whether a `/` starts a regular expression and a `<` starts JSX is decided by the token before
 * it, exactly where that token decides it; where it does not (after `}`, `++`, `--`, `of`, `yield`
 * or `await`, or at the start of a line after a name or value), the file is refused rather than
 * guessed. So is anything unterminated or unbalanced,
 * a backslash outside a string, a JSX tag that reads like a generic (`<T,>`, `<T extends U>`,
 * `<T>(`), an HTML-like comment (`<!--`, `-->`) and nesting over 200 deep. A private name
 * (`#return`) is a name. A byte order mark, then a hashbang line, come before the code. Besides
 * the code without its comments, `tokenize` gives the prose: the text of strings, templates,
 * regular expressions and JSX, where a word is no keyword. R2 refuses a file it cannot read.
 */
type Prev = 'start' | 'value' | 'unsure';
/** `line`: a line break came after the last token, so a statement may have ended there. */
type State = {
  prev: Prev;
  braces: number;
  parens: Prev[];
  word: string;
  member: boolean;
  line: boolean;
};

/** Words after which an expression starts: a `/` there is a regular expression, a `<` JSX. */
const STARTS = new Set(
  'return typeof instanceof in new delete void throw case do else extends default'.split(' '),
);
/** Words that are an operator or a plain name, depending on more than the token before. */
const UNSURE = new Set(['of', 'yield', 'await']);
/** A `)` closing these words' parentheses ends a statement head: an expression starts after it. */
const HEADS = new Set(['if', 'for', 'while', 'with']);
const WORD = /[\p{ID_Continue}$\u200c\u200d]+/uy;
const NUMBER = /\.?\d[\w.]*(?:(?<=[eE])[+-]\d\w*)?/y;
const BREAK = /[\n\r\u2028\u2029]/;
const UNREADABLE = Symbol('unreadable');

type Range = readonly [start: number, end: number];
/** The code with each comment blanked (line breaks kept), and the prose ranges, in order. */
export type Tokenized = Readonly<{ code: string; prose: readonly Range[] }>;

/** The file read as tokens, or `undefined` when it cannot be read for certain. */
export function tokenize(text: string, jsx: boolean): Tokenized | undefined {
  const tokens = new Tokens(text, jsx);
  try {
    tokens.begin();
    tokens.code(false);
  } catch (error) {
    if (error === UNREADABLE) return;
    throw error;
  }
  let code = '';
  let from = 0;
  for (const [start, end] of tokens.comments) {
    code += text.slice(from, start) + text.slice(start, end).replace(/[^\n\r\u2028\u2029]/g, ' ');
    from = end;
  }
  return { code: code + text.slice(from), prose: tokens.prose };
}

export const withoutComments = (text: string, jsx: boolean) => tokenize(text, jsx)?.code;

/** Whether offset `at` lies in prose (`prose` is in order and never overlaps). */
export function inProse(prose: readonly Range[], at: number): boolean {
  let low = 0;
  let high = prose.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const [start, end] = prose[middle] as Range;
    if (at < start) high = middle - 1;
    else if (at >= end) low = middle + 1;
    else return true;
  }
  return false;
}

export const fail = (): never => {
  throw UNREADABLE;
};

/** The tokenizer's reading place, shared with its JSX part (milestone-tokens-jsx.ts). */
export class Tokens {
  readonly comments: Range[] = [];
  readonly prose: Range[] = [];
  i = 0;
  private depth = 0;
  readonly text: string;
  private readonly jsx: boolean;
  constructor(text: string, jsx: boolean) {
    this.text = text;
    this.jsx = jsx;
  }

  take(pattern: RegExp) {
    pattern.lastIndex = this.i;
    const found = pattern.exec(this.text)?.[0] ?? '';
    this.i += found.length;
    return found;
  }

  nested(read: () => void) {
    if (++this.depth > 200) fail();
    read();
    this.depth--;
  }

  at(value: string) {
    return this.text.startsWith(value, this.i);
  }

  /** A byte order mark, then a hashbang line: both come before the code. */
  begin() {
    if (this.at('\ufeff')) this.i++;
    if (this.at('#!')) this.comment(true);
  }

  /** A comment from here to the line's end (`//`) or past its `*\/`. */
  private comment(line: boolean) {
    const { text } = this;
    const start = this.i;
    if (line) while (this.i < text.length && !BREAK.test(text.charAt(this.i))) this.i++;
    else {
      const end = text.indexOf('*/', this.i + 2);
      this.i = end < 0 ? fail() : end + 2;
    }
    this.comments.push([start, this.i]);
  }

  /** Comments and white space inside a JSX tag. */
  space() {
    for (;;) {
      if (/\s/.test(this.text.charAt(this.i))) this.i++;
      else if (this.at('//') || this.at('/*')) this.comment(this.at('//'));
      else return;
    }
  }

  /** From after an opening quote past its closing one; a raw line break fails. */
  private string(quote: string) {
    const { text } = this;
    const start = this.i;
    for (; this.i < text.length; this.i++) {
      const char = text.charAt(this.i);
      if (char === '\\') this.i += text.startsWith('\r\n', this.i + 1) ? 2 : 1;
      else if (char === quote) {
        this.prose.push([start, this.i]);
        this.i++;
        return;
      } else if (char === '\n' || char === '\r') fail();
    }
    fail();
  }

  /** From after an opening backtick past its closing one, reading each `${…}` as code. */
  private template() {
    const { text } = this;
    let start = this.i;
    while (this.i < text.length) {
      const char = text.charAt(this.i);
      if (char !== '`' && !this.at('${')) {
        this.i += char === '\\' ? 2 : 1;
        continue;
      }
      this.prose.push([start, this.i]);
      if (char === '`') {
        this.i++;
        return;
      }
      this.i += 2;
      this.nested(() => this.code(true));
      start = this.i;
    }
    fail();
  }

  /** From an opening `/` past the regular expression's flags. */
  private regex() {
    const { text } = this;
    const start = this.i;
    let inClass = false;
    for (this.i++; this.i < text.length; this.i++) {
      const char = text.charAt(this.i);
      if (BREAK.test(char) || (char === '\\' && BREAK.test(text.charAt(this.i + 1)))) fail();
      if (char === '\\') this.i++;
      else if (char === '[' || char === ']') inClass = char === '[';
      else if (char === '/' && !inClass) {
        this.i++;
        this.take(WORD);
        this.prose.push([start, this.i]);
        return;
      }
    }
    fail();
  }

  /** Code to the end of the file, or (`closes`, in a hole or JSX braces) past its closing `}`. */
  code(closes: boolean) {
    const state: State = {
      prev: 'start',
      braces: 0,
      parens: [],
      word: '',
      member: false,
      line: false,
    };
    while (this.i < this.text.length) {
      const char = this.text.charAt(this.i);
      const from = this.i;
      if (/\s/.test(char)) this.i++;
      else if (this.at('//') || this.at('/*')) this.comment(this.at('//'));
      else if (this.at('<!--') || this.at('-->')) fail();
      else if (char === '}' && !state.braces) {
        if (!closes || state.parens.length) fail();
        this.i++;
        return;
      } else {
        state.prev = this.token(state, char);
        state.line = false;
        continue;
      }
      if (BREAK.test(this.text.slice(from, this.i))) state.line = true;
    }
    if (closes || state.braces || state.parens.length) fail();
  }

  /**
   * One token of code; what it returns decides the next `/` and `<`. A `/` or `<` that starts a
   * line after a name or value is refused: a statement may have ended there (`let u`, `debugger`,
   * `break`, a type), and a parser then reads a regular expression or JSX, not a division.
   */
  private token(state: State, char: string): Prev {
    const { prev } = state;
    const jsx = this.jsx && char === '<';
    if ((char === '/' || jsx) && (prev === 'unsure' || (prev === 'value' && state.line))) fail();
    if (char === '/' && prev === 'start') this.regex();
    else if (jsx && prev === 'start') element(this);
    else if (char === "'" || char === '"') {
      this.i++;
      this.string(char);
    } else if (char === '`') {
      this.i++;
      this.nested(() => this.template());
    } else if (/\d/.test(char) || (char === '.' && /\d/.test(this.text.charAt(this.i + 1))))
      this.take(NUMBER);
    else if (char === ']') this.i++;
    else if (char === ')') {
      this.i++;
      state.word = '';
      state.member = false;
      return state.parens.pop() ?? fail();
    } else return this.punctuation(state, char);
    state.word = '';
    state.member = false;
    return 'value';
  }

  /** Brackets, words, member dots, `++`, `--`, TypeScript's `!` and every other operator. */
  private punctuation(state: State, char: string): Prev {
    const { prev, word, member } = state;
    state.word = '';
    state.member = false;
    if (char === '\\') fail();
    // A private name (`#return`) is a name, whatever word it holds.
    if (char === '#') {
      this.i++;
      this.take(WORD);
      return 'value';
    }
    const found = this.take(WORD);
    if (found) {
      state.word = member ? '' : found;
      if (member || !(STARTS.has(found) || UNSURE.has(found))) return 'value';
      return STARTS.has(found) ? 'start' : 'unsure';
    }
    if (char === '(')
      state.parens.push(HEADS.has(word) ? 'start' : prev === 'unsure' ? 'unsure' : 'value');
    if (char === '{') state.braces++;
    if (char === '}') state.braces--;
    const spread = this.at('...');
    const chain = this.at('?.');
    if (char === '.' || chain) state.member = !spread;
    this.i += spread ? 3 : chain ? 2 : 1;
    if (char === '}' || ((char === '+' || char === '-') && this.text[this.i] === char)) {
      if (char !== '}') this.i++;
      return 'unsure';
    }
    return char === '!' && this.text[this.i] !== '=' && prev === 'value' ? 'value' : 'start';
  }
}
