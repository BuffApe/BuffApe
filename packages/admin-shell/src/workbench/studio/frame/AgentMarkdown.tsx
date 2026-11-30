import type { ElementType } from 'react';
import { bodyText } from '../../../components/styles.ts';
import { MarkdownTable } from './MarkdownTable.tsx';
import { type Block, blocks } from './markdown-blocks.ts';
import { codeStyle, inline } from './markdown-inline.tsx';

/** A deliberately small Markdown subset for agent replies. HTML is always React text. */
export function AgentMarkdown({ text }: { text: string }) {
  return (
    <div
      style={{
        ...bodyText,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 'var(--space-3)',
        minInlineSize: 0,
        overflowWrap: 'anywhere',
      }}
    >
      {blocks(text).map((block, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static blocks have no persistent identity
        <MarkdownBlock key={index} block={block} />
      ))}
    </div>
  );
}

function MarkdownBlock({ block }: { block: Block }) {
  if (block.kind === 'heading') {
    const Heading = `h${block.level}` as ElementType;
    return (
      <Heading
        style={{
          margin: 0,
          fontSize: block.level <= 2 ? 'var(--font-size-title)' : 'var(--font-size-body)',
          fontWeight: 'var(--weight-bold)',
          lineHeight: 'var(--line-height-title)',
          color: 'var(--text-strong)',
        }}
      >
        {inline(block.text)}
      </Heading>
    );
  }
  if (block.kind === 'table') return <MarkdownTable block={block} />;
  if (block.kind === 'code')
    return (
      <pre
        style={{
          ...codeStyle,
          margin: 0,
          padding: 'var(--space-3)',
          whiteSpace: 'pre-wrap',
          minInlineSize: 0,
        }}
      >
        <code translate="no">{block.lines.join('\n')}</code>
      </pre>
    );
  if (block.kind === 'paragraph')
    return <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{inline(block.lines.join('\n'))}</p>;
  if (block.kind === 'literal')
    return (
      <p translate="no" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
        {block.lines.join('\n')}
      </p>
    );
  const List = block.kind;
  return (
    <List style={{ margin: 0, paddingInlineStart: 'var(--space-5)' }}>
      {block.lines.map((line, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static lines can repeat
        <li key={n}>{inline(line)}</li>
      ))}
    </List>
  );
}
