export interface Token {
  text: string;
  start: number;
  end: number;
  children?: Token[];
}

const CLOSING = new Map([
  ['{', '}'],
  ['[', ']'],
  ['(', ')'],
]);

/** Group balanced delimiters and retain source offsets for edits. Never skip an unknown token. */
export function configTokens(source: string, refuse: () => never): Token[] {
  const lex =
    /\s+|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/|'(?:\\[\s\S]|[^'\\\r\n\u2028\u2029])*'|"(?:\\[\s\S]|[^"\\\r\n\u2028\u2029])*"|\x60(?:\\[\s\S]|[^\x60\\$]|\$(?!\{))*\x60|[\w$]+|[{}[\](),:;.?=<>!&|+*%~^-]/y;
  const root: Token[] = [];
  const groups: Token[] = [];
  while (lex.lastIndex < source.length) {
    const match = lex.exec(source);
    if (!match) refuse();
    const [text] = match;
    if (/^(?:\s|\/\/|\/\*)/.test(text)) continue;
    const current = groups.at(-1);
    if (text === '}' || text === ']' || text === ')') {
      if (!current || CLOSING.get(current.text) !== text) refuse();
      current.end = lex.lastIndex;
      groups.pop();
      continue;
    }
    const token: Token = { text, start: match.index, end: lex.lastIndex };
    (current?.children ?? root).push(token);
    if (CLOSING.has(text)) {
      token.children = [];
      groups.push(token);
    }
  }
  if (groups.length) refuse();
  return root;
}

const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' };

export function literalString(text: string | undefined, refuse: () => never): string {
  if (!text || !/^['"\x60]/.test(text)) refuse();
  const value = text.slice(1, -1);
  if (text.startsWith('\x60') && /\r/.test(value)) refuse();
  return value.replace(/\\(u[\da-fA-F]{4}|x[\da-fA-F]{2}|[\s\S])/g, (_, escaped: string) => {
    if (escaped.length > 1) return String.fromCharCode(Number.parseInt(escaped.slice(1), 16));
    if (/^['"\x60\\$]$/.test(escaped)) return escaped;
    return escapes[escaped] ?? refuse();
  });
}
