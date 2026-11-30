import { fail, type Tokens } from './milestone-tokens.ts';

/**
 * JSX for R2's tokenizer (milestone-tokens.ts): an element from its `<` past its end. Its text and
 * its attributes' strings are prose; its braces hold code. A tag that reads like a generic
 * (`<T,>`, `<T extends U>`, `<T>(`) is refused, as is a closing tag that is not the opening one's.
 */
const NAME = /[\p{ID_Continue}$.:-]*/uy;

export function element(tokens: Tokens) {
  tokens.nested(() => {
    tokens.i++;
    tokens.space();
    const name = tokens.take(NAME);
    tokens.space();
    if (tokens.at('<') || tokens.at(',') || tokens.at('extends')) fail();
    if (attributes(tokens)) return;
    if (/^\s*\(/.test(tokens.text.slice(tokens.i, tokens.i + 256))) fail();
    children(tokens, name);
  });
}

/** A tag's attributes: `true` when it closes itself. */
function attributes(tokens: Tokens): boolean {
  for (;;) {
    tokens.space();
    if (tokens.at('/>') || tokens.at('>')) {
      const closes = tokens.at('/');
      tokens.i += closes ? 2 : 1;
      return closes;
    }
    if (tokens.at('{')) {
      tokens.i++;
      tokens.nested(() => tokens.code(true));
      continue;
    }
    if (!tokens.take(NAME)) fail();
    tokens.space();
    if (!tokens.at('=')) continue;
    tokens.i++;
    tokens.space();
    attribute(tokens);
  }
}

function attribute(tokens: Tokens) {
  const char = tokens.text.charAt(tokens.i);
  if (char === '"' || char === "'") {
    const end = tokens.text.indexOf(char, tokens.i + 1);
    if (end < 0) fail();
    tokens.prose.push([tokens.i + 1, end]);
    tokens.i = end + 1;
  } else if (char === '{') {
    tokens.i++;
    tokens.nested(() => tokens.code(true));
  } else if (char === '<') element(tokens);
  else fail();
}

/** Text, `{…}` and elements up to the closing tag named `name`. */
function children(tokens: Tokens, name: string) {
  const { text } = tokens;
  let start = tokens.i;
  while (tokens.i < text.length) {
    const char = text.charAt(tokens.i);
    if (char !== '{' && char !== '<') {
      tokens.i++;
      continue;
    }
    tokens.prose.push([start, tokens.i]);
    if (char === '{') {
      tokens.i++;
      tokens.nested(() => tokens.code(true));
    } else if (/^<\s*\//.test(text.slice(tokens.i, tokens.i + 256))) {
      tokens.i = text.indexOf('/', tokens.i) + 1;
      tokens.space();
      if (tokens.take(NAME) !== name) fail();
      tokens.space();
      if (!tokens.at('>')) fail();
      tokens.i++;
      return;
    } else element(tokens);
    start = tokens.i;
  }
  fail();
}
