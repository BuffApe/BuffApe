// Markdown: a product's own Markdown (a playbook), read-only. Headings, paragraphs, lists and bold:
// the little a playbook uses. Text only, never HTML, so nothing in the file can run.
import { Fragment, type ReactNode } from 'react';
import { bodyText } from './styles.ts';

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'paragraph'; text: string };

/** The file's blocks: `#` headings, `-` or `*` list items, and paragraphs between blank lines. */
export function markdownBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (heading?.[1] && heading[2] !== undefined) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] });
    } else if (item?.[1] !== undefined) {
      flush();
      const last = blocks.at(-1);
      if (last?.kind === 'list') last.items.push(item[1]);
      else blocks.push({ kind: 'list', items: [item[1]] });
    } else paragraph.push(line);
  }
  flush();
  return blocks;
}

/** `**bold**` within a line. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line never move
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line never move
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

const heading = (level: number) => ({
  margin: 0,
  fontFamily: 'var(--font-display)',
  fontWeight: 'var(--weight-heading)',
  color: 'var(--text-strong)',
  fontSize: level <= 1 ? 'var(--font-size-title)' : 'var(--font-size-body)',
  lineHeight: level <= 1 ? 'var(--line-height-title)' : 'var(--line-height-body)',
});

/** Markdown as read-only text, in the console's type. */
export function Markdown({ source }: { source: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', minWidth: 0 }}>
      {markdownBlocks(source).map((b, i) => {
        const key = `${i}`;
        if (b.kind === 'heading') {
          const H = b.level <= 1 ? 'h2' : 'h3';
          return (
            <H key={key} style={heading(b.level)}>
              {inline(b.text)}
            </H>
          );
        }
        if (b.kind === 'list') {
          return (
            <ul
              key={key}
              style={{
                ...bodyText,
                margin: 0,
                paddingInlineStart: 'var(--space-5)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-1)',
              }}
            >
              {b.items.map((x) => (
                <li key={x}>{inline(x)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={key} style={{ ...bodyText, margin: 0, overflowWrap: 'anywhere' }}>
            {inline(b.text)}
          </p>
        );
      })}
    </div>
  );
}
