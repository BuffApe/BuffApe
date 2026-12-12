// Draft P2's blocks as a reader sees them: text, lists, quotes, callouts and code. The docs
// components (steps, tabs, cards, accordion, code group, image) are in content-p2-blocks-docs.tsx.
// A block the release lacks renders as nothing (CT19), so the body never fails.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import {
  Accordion,
  Cards,
  CodeGroup,
  Figure,
  Steps,
  TabsBlock,
} from './content-p2-blocks-docs.tsx';
import { CodeLines, CopyCode, codeBox } from './content-p2-code.tsx';
import type { Block } from './content-p2-data.ts';
import { Data, hairline, headingText, labelText, readText } from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

const CALLOUT = {
  note: ['info', 'info'],
  tip: ['success', 'sparkles'],
  warning: ['attention', 'triangle-alert'],
} as const;

export function Callout({ tone, text }: { tone: keyof typeof CALLOUT; text: string }) {
  const t = useP2T();
  const [ink, icon] = CALLOUT[tone];
  return (
    <aside
      style={{
        display: 'flex',
        gap: 'var(--space-3)',
        padding: 'var(--space-4)',
        borderRadius: 'var(--radius-md)',
        background: `var(--${ink}-tint)`,
        border: `var(--border-width-hairline) solid var(--${ink}-border)`,
      }}
    >
      <span style={{ color: `var(--${ink}-ink)`, display: 'inline-flex' }}>
        <Icon name={icon} size="var(--icon-md)" />
      </span>
      <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
        <p style={{ ...labelText, color: `var(--${ink}-ink)` }}>{t(`p2.callout.${tone}`)}</p>
        <p style={{ ...readText, fontSize: 'var(--font-size-body)', color: 'var(--text-strong)' }}>
          <Data>{text}</Data>
        </p>
      </div>
    </aside>
  );
}

function Code({ file, text, phone }: { file: string; text: string; phone?: boolean }) {
  return (
    <div style={codeBox}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingInlineStart: 'var(--space-4)',
          paddingInlineEnd: 'var(--space-1)',
          borderBlockEnd: hairline,
          background: 'var(--surface-panel)',
        }}
      >
        <span style={labelText}>
          <Data>{file}</Data>
        </span>
        <CopyCode phone={phone} />
      </div>
      <CodeLines text={text} />
    </div>
  );
}

export function BlockView({ block, phone }: { block: Block; phone?: boolean }) {
  switch (block.type) {
    case 'heading':
      return (
        <h2 id={block.id} style={{ ...headingText, marginBlockStart: 'var(--space-4)' }}>
          <Data>{block.text}</Data>
        </h2>
      );
    case 'paragraph':
      return (
        <p style={readText}>
          <Data>{block.text}</Data>
        </p>
      );
    case 'list':
      return (
        <ul
          style={{
            ...readText,
            paddingInlineStart: 'var(--space-6)',
            display: 'grid',
            gap: 'var(--space-1)',
          }}
        >
          {block.items.map((item) => (
            <li key={item}>
              <Data>{item}</Data>
            </li>
          ))}
        </ul>
      );
    case 'quote':
      return (
        <blockquote
          style={{
            ...readText,
            margin: 0,
            paddingInlineStart: 'var(--space-4)',
            borderInlineStart: 'var(--border-width-selected) solid var(--brand-solid)',
            fontFamily: 'var(--font-display)',
            fontSize: 'var(--font-size-title)',
            lineHeight: 'var(--line-height-title)',
            color: 'var(--text-strong)',
          }}
        >
          <Data>{block.text}</Data>
        </blockquote>
      );
    case 'callout':
      return <Callout tone={block.tone} text={block.text} />;
    case 'code':
      return <Code file={block.file} text={block.text} phone={phone} />;
    case 'steps':
      return <Steps steps={block.steps} />;
    case 'tabs':
      return <TabsBlock tabs={block.tabs} phone={phone} />;
    case 'cards':
      return <Cards cards={block.cards} phone={phone} />;
    case 'accordion':
      return <Accordion items={block.items} phone={phone} />;
    case 'codegroup':
      return <CodeGroup files={block.files} phone={phone} />;
    case 'image':
      return <Figure alt={block.alt} caption={block.caption} />;
    default:
      return null;
  }
}

export function Body({ blocks, phone }: { blocks: readonly Block[]; phone?: boolean }) {
  return (
    <div style={{ display: 'grid', gap: 'var(--space-5)' }}>
      {blocks.map((b) => (
        <BlockView key={b.id} block={b} phone={phone} />
      ))}
    </div>
  );
}
