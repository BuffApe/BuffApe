// Markdown: a product's own Markdown (a playbook, a brief), read-only. Headings, paragraphs, lists
// (numbered where the file numbers them), bold and code: the little such a file uses. Text only,
// never HTML, and a link keeps only its words, so nothing in the file can run or lead away.
import { type CSSProperties, Fragment, type ReactNode } from 'react';
import { bodyText } from './styles.ts';

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; items: string[]; start?: number }
  | { kind: 'paragraph'; text: string };

/**
 * The file's blocks: `#` headings, `-`/`*`/`+` and `1.` list items (an indented line continues an item),
 * `>` quotes as plain paragraphs, and paragraphs between blank lines.
 */
export function markdownBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: Extract<Block, { kind: 'list' }> | undefined;
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim().replace(/^>\s?/, '');
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^(?:[-*+]|(\d+)[.)])\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (heading?.[1] && heading[2] !== undefined) {
      flush();
      list = undefined;
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] });
    } else if (item?.[2] !== undefined) {
      flush();
      const start = item[1] === undefined ? undefined : Number(item[1]);
      if (!list || (list.start === undefined) !== (start === undefined)) {
        list = { kind: 'list', items: [], ...(start === undefined ? {} : { start }) };
        blocks.push(list);
      }
      list.items.push(item[2]);
    } else if (list && /^\s/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line}`;
    } else {
      list = undefined;
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

/** `**bold**` and `code` within a line; a link shows its words only. */
function inline(text: string): ReactNode {
  const words = text.replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1');
  return words.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) => {
    const key = `${i}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2)
      return (
        <code key={key} translate="no" style={{ fontFamily: 'var(--font-mono)' }}>
          {part.slice(1, -1)}
        </code>
      );
    return <Fragment key={key}>{part}</Fragment>;
  });
}

type Size = 'base' | 'read';

/** Read: the reading size, with room between lines and about 68 characters a line. */
const prose = (size: Size): CSSProperties =>
  size === 'read'
    ? {
        margin: 0,
        fontSize: 'var(--font-size-body-lg)',
        lineHeight: 'var(--line-height-body-lg)',
        color: 'var(--text-body)',
        overflowWrap: 'break-word',
      }
    : { ...bodyText, margin: 0, overflowWrap: 'anywhere' };

const heading = (level: number, size: Size): CSSProperties => {
  const big = size === 'read' ? level <= 2 : level <= 1;
  return {
    margin: 0,
    ...(size === 'read' ? { marginBlockStart: 'var(--space-3)' } : {}),
    overflowWrap: 'anywhere',
    fontFamily: 'var(--font-display)',
    fontWeight: 'var(--weight-heading)',
    color: 'var(--text-strong)',
    fontSize: big
      ? 'var(--font-size-title)'
      : size === 'read'
        ? 'var(--font-size-body-lg)'
        : 'var(--font-size-body)',
    lineHeight: big
      ? 'var(--line-height-title)'
      : size === 'read'
        ? 'var(--line-height-body-lg)'
        : 'var(--line-height-body)',
  };
};

/** Markdown as read-only text, in the console's type, or set for reading. */
export function Markdown({ source, size = 'base' }: { source: string; size?: Size }) {
  const read = size === 'read';
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: read ? 'var(--space-4)' : 'var(--space-3)',
        minWidth: 0,
        ...(read ? { maxInlineSize: '68ch' } : {}),
      }}
    >
      {markdownBlocks(source).map((b, i) => {
        const key = `${i}`;
        if (b.kind === 'heading') {
          const H = (read ? (b.level <= 2 ? 'h3' : 'h4') : b.level <= 1 ? 'h2' : 'h3') as 'h3';
          return (
            <H key={key} style={heading(b.level, size)}>
              {inline(b.text)}
            </H>
          );
        }
        if (b.kind === 'list') {
          const List = b.start === undefined ? 'ul' : 'ol';
          return (
            <List
              key={key}
              start={b.start}
              style={{
                ...prose(size),
                paddingInlineStart: read ? 'var(--space-6)' : 'var(--space-5)',
                display: 'flex',
                flexDirection: 'column',
                gap: read ? 'var(--space-2)' : 'var(--space-1)',
              }}
            >
              {b.items.map((x, n) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a list's items never move; two may match
                <li key={n}>{inline(x)}</li>
              ))}
            </List>
          );
        }
        return (
          <p key={key} style={prose(size)}>
            {inline(b.text)}
          </p>
        );
      })}
    </div>
  );
}
