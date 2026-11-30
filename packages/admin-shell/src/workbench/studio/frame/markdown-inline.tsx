import type { CSSProperties, ReactNode } from 'react';
import { monoText } from '../../../components/styles.ts';

export const codeStyle: CSSProperties = {
  ...monoText,
  background: 'var(--surface-sunken)',
  borderRadius: 'var(--radius-sm)',
  padding: 'var(--space-1)',
};

const linkStyle = {
  color: 'var(--brand-ink)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minInlineSize: 'var(--target)',
  minBlockSize: 'var(--target)',
  maxInlineSize: '100%',
  boxSizing: 'border-box',
  paddingInline: 'var(--space-2)',
  verticalAlign: 'middle',
  overflowWrap: 'anywhere',
} as const;

/** Calls move forward; a missing closer is searched for only once, even with many openers. */
function next(text: string, delimiter: string) {
  let found: number | undefined;
  return (from: number): number => {
    if (found === undefined || (found >= 0 && found < from)) found = text.indexOf(delimiter, from);
    return found;
  };
}

type Token = {
  start: number;
  end: number;
  kind: 'code' | 'bold' | 'italic' | 'link';
  text: string;
  href?: string;
};

/** Cached delimiter searches keep unmatched markers linear, with the existing match precedence. */
function* tokens(text: string): Generator<Token> {
  const tick = next(text, '`');
  const star = next(text, '*');
  const bold = next(text, '**');
  const bracket = next(text, ']');
  const paren = next(text, ')');
  const newline = next(text, '\n');
  const dotBreaks = ['\r', '\u2028', '\u2029'].map((marker) => next(text, marker));
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (char !== '`' && char !== '*' && char !== '[') continue;
    const line = newline(at + 1);
    const lineEnd = line < 0 ? text.length : line;
    let end = -1;
    let start = at + 1;
    let kind: Token['kind'] = 'code';
    let href: string | undefined;
    if (char === '`') end = tick(start);
    else if (char === '*') {
      if (text[at + 1] === '*') {
        const close = bold(at + 3);
        const stop = Math.min(
          lineEnd,
          ...dotBreaks.map((find) => {
            const n = find(at + 1);
            return n < 0 ? text.length : n;
          }),
        );
        if (close >= 0 && close < stop) {
          end = close;
          start++;
          kind = 'bold';
        }
      }
      if (end < 0) {
        end = star(start);
        kind = 'italic';
      }
    } else {
      end = bracket(start);
      if (end <= start || end >= lineEnd || text[end + 1] !== '(') continue;
      const close = paren(end + 2);
      if (close <= end + 2 || close >= lineEnd) continue;
      href = text.slice(end + 2, close);
      yield { start: at, end: close + 1, kind: 'link', text: text.slice(start, end), href };
      at = close;
      continue;
    }
    if (end <= start || end >= lineEnd) continue;
    const after = end + (kind === 'bold' ? 2 : 1);
    yield { start: at, end: after, kind, text: text.slice(start, end) };
    at = after - 1;
  }
}

function safeLink(href: string): boolean {
  return (
    /^(https?:\/\/|mailto:|#|\/(?!\/))/i.test(href) &&
    !/[\s\\]/.test(href) &&
    !Array.from(href).some((char) => char.charCodeAt(0) < 32)
  );
}

/** Text only by default: HTML is never parsed and links use an explicit protocol allowlist. */
export function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const token of tokens(text)) {
    parts.push(literal(text.slice(start, token.start), `text-${token.start}`));
    const { kind, text: content, href } = token;
    const key = token.start;
    if (kind === 'code')
      parts.push(
        <code key={key} translate="no" style={codeStyle}>
          {content}
        </code>,
      );
    else if (kind === 'bold') parts.push(<strong key={key}>{inline(content)}</strong>);
    else if (kind === 'italic') parts.push(<em key={key}>{inline(content)}</em>);
    else if (href && safeLink(href))
      parts.push(
        <a key={key} href={href} style={linkStyle}>
          {inline(content)}
        </a>,
      );
    else
      parts.push(
        <span key={key} translate="no">
          {text.slice(token.start, token.end)}
        </span>,
      );
    start = token.end;
  }
  parts.push(literal(text.slice(start), 'tail'));
  return parts;
}

/** Inert HTML source is data, like code, not interface copy. Never interpret it. */
function literal(text: string, key: string): ReactNode {
  let opened = -1;
  let tag = false;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '<' && opened < 0) opened = at;
    if (text[at] !== '>') continue;
    if (opened >= 0 && at > opened + 1) {
      tag = true;
      break;
    }
    opened = -1;
  }
  return tag ? (
    <span key={key} translate="no">
      {text}
    </span>
  ) : (
    text
  );
}
