// Draft P2's docs components: steps, tabs, cards, accordion, a code group with copy, and an
// image with its caption. Each works without JavaScript (tabs as links, the accordion as details).
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import type { IconName } from '../../../packages/admin-shell/src/components/icons.ts';
import { CodeLines, CopyCode, codeBox } from './content-p2-code.tsx';
import {
  control,
  Data,
  hairline,
  mutedText,
  readText,
  smallText,
  strongText,
} from './content-p2-ui.tsx';

export function Steps({ steps }: { steps: readonly { title: string; text: string }[] }) {
  return (
    <ol
      style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-5)' }}
    >
      {steps.map((s, i) => (
        <li key={s.title} style={{ display: 'flex', gap: 'var(--space-4)' }}>
          <span
            aria-hidden
            style={{
              flex: 'none',
              display: 'grid',
              placeItems: 'center',
              inlineSize: 'var(--control-sm)',
              blockSize: 'var(--control-sm)',
              borderRadius: 'var(--radius-pill)',
              background: 'var(--brand-tint-strong)',
              color: 'var(--brand-ink)',
              ...strongText,
            }}
          >
            {(i + 1).toLocaleString()}
          </span>
          <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
            <p style={strongText}>
              <Data>{s.title}</Data>
            </p>
            <p style={{ ...readText, fontSize: 'var(--font-size-body)' }}>
              <Data>{s.text}</Data>
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** A row of tab names over one panel; the first is open. */
function TabRow({ names, phone }: { names: readonly string[]; phone?: boolean }) {
  return (
    <div
      style={{
        display: 'flex',
        gap: 'var(--space-1)',
        borderBlockEnd: hairline,
        paddingInline: 'var(--space-2)',
      }}
    >
      {names.map((n, i) => (
        <a
          key={n}
          href="#top"
          aria-current={i === 0 ? 'true' : undefined}
          style={{
            ...control(phone),
            borderRadius: 0,
            borderBlockEnd: `var(--border-width-selected) solid ${i === 0 ? 'var(--brand-solid)' : 'transparent'}`,
            color: i === 0 ? 'var(--text-strong)' : 'var(--text-muted)',
          }}
        >
          <Data>{n}</Data>
        </a>
      ))}
    </div>
  );
}

export function TabsBlock({
  tabs,
  phone,
}: {
  tabs: readonly { label: string; text: string }[];
  phone?: boolean;
}) {
  return (
    <div style={{ border: hairline, borderRadius: 'var(--radius-md)' }}>
      <TabRow names={tabs.map((t) => t.label)} phone={phone} />
      <p style={{ ...readText, fontSize: 'var(--font-size-body)', padding: 'var(--space-4)' }}>
        <Data>{tabs[0]?.text}</Data>
      </p>
    </div>
  );
}

export function Cards({
  cards,
  phone,
}: {
  cards: readonly { icon: IconName; title: string; text: string }[];
  phone?: boolean;
}) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: phone ? '1fr' : 'repeat(3, minmax(0, 1fr))',
        gap: 'var(--space-3)',
      }}
    >
      {cards.map((c) => (
        <a
          key={c.title}
          href="#top"
          style={{
            display: 'grid',
            gap: 'var(--space-2)',
            alignContent: 'start',
            padding: 'var(--space-4)',
            border: hairline,
            borderRadius: 'var(--radius-md)',
            background: 'var(--surface-panel)',
            textDecoration: 'none',
          }}
        >
          <span style={{ color: 'var(--brand-ink)', display: 'inline-flex' }}>
            <Icon name={c.icon} size="var(--icon-md)" />
          </span>
          <span style={strongText}>
            <Data>{c.title}</Data>
          </span>
          <span style={mutedText}>
            <Data>{c.text}</Data>
          </span>
        </a>
      ))}
    </div>
  );
}

export function Accordion({
  items,
  phone,
}: {
  items: readonly { title: string; text: string }[];
  phone?: boolean;
}) {
  return (
    <div style={{ border: hairline, borderRadius: 'var(--radius-md)' }}>
      {items.map((item, i) => (
        <details
          key={item.title}
          open={i === 0}
          style={{ borderBlockStart: i === 0 ? 'none' : hairline }}
        >
          <summary
            style={{
              ...control(phone),
              justifyContent: 'space-between',
              inlineSize: '100%',
              boxSizing: 'border-box',
              paddingInline: 'var(--space-4)',
              listStyle: 'none',
              color: 'var(--text-strong)',
            }}
          >
            <Data>{item.title}</Data>
            <Icon name={i === 0 ? 'chevron-up' : 'chevron-down'} size="var(--icon-sm)" />
          </summary>
          <p
            style={{
              ...smallText,
              paddingInline: 'var(--space-4)',
              paddingBlockEnd: 'var(--space-4)',
            }}
          >
            <Data>{item.text}</Data>
          </p>
        </details>
      ))}
    </div>
  );
}

export function CodeGroup({
  files,
  phone,
}: {
  files: readonly { label: string; text: string }[];
  phone?: boolean;
}) {
  return (
    <div style={codeBox}>
      <div style={{ display: 'flex', alignItems: 'center', background: 'var(--surface-panel)' }}>
        <div style={{ flex: 1 }}>
          <TabRow names={files.map((f) => f.label)} phone={phone} />
        </div>
        <div style={{ borderBlockEnd: hairline, paddingInlineEnd: 'var(--space-1)' }}>
          <CopyCode phone={phone} />
        </div>
      </div>
      <CodeLines text={files[0]?.text ?? ''} />
    </div>
  );
}

/** The image: drawn here as a plain picture of a dashboard, its alt text on the figure. */
export function Figure({ alt, caption }: { alt: string; caption: string }) {
  const bar = (w: string, c = 'var(--border-default)') => (
    <span
      style={{
        display: 'block',
        blockSize: 'var(--space-2)',
        inlineSize: w,
        borderRadius: 'var(--radius-pill)',
        background: c,
      }}
    />
  );
  return (
    <figure style={{ margin: 0, display: 'grid', gap: 'var(--space-2)' }}>
      <div
        role="img"
        aria-label={alt}
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 3fr',
          gap: 'var(--space-4)',
          padding: 'var(--space-5)',
          border: hairline,
          borderRadius: 'var(--radius-md)',
          background: 'var(--surface-sunken)',
          alignItems: 'start',
        }}
      >
        <span style={{ display: 'grid', alignContent: 'start', gap: 'var(--space-3)' }}>
          {bar('80%', 'var(--brand-solid)')}
          {bar('60%')}
          {bar('70%')}
        </span>
        <span
          style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--space-3)' }}
        >
          {['a', 'b', 'c'].map((k) => (
            <span
              key={k}
              style={{
                display: 'grid',
                alignContent: 'start',
                gap: 'var(--space-2)',
                padding: 'var(--space-3)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--surface-panel)',
                border: hairline,
              }}
            >
              {bar('50%', 'var(--brand-tint-strong)')}
              {bar('90%')}
              {bar('70%')}
            </span>
          ))}
        </span>
      </div>
      <figcaption style={{ ...mutedText, textAlign: 'center' }}>
        <Data>{caption}</Data>
      </figcaption>
    </figure>
  );
}
