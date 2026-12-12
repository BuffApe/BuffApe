// Draft P4's showcase: each site section on its own, with its variants, as the editor's block
// picker offers them (CT15 builds one renderer each). Two scenes, so each screenshot stays short.
import type { ReactNode } from 'react';
import { labelText, mutedText, titleText } from './content-p2-ui.tsx';
import { variants } from './content-p4-data.ts';
import { SectionView } from './content-p4-section.tsx';
import { useP4T } from './content-p4-words.ts';

type Name = keyof typeof variants;
export const showParts: Record<'a' | 'b', readonly Name[]> = {
  a: ['hero', 'heroImage', 'features', 'featuresPlain', 'steps', 'plans'],
  b: ['quote', 'quotePlain', 'faq', 'cards', 'cardsPlain', 'band', 'bandQuiet'],
};

export interface ContentP4ShowProps {
  phone?: boolean;
  part: 'a' | 'b';
}

function Part({ name, children }: { name: Name; children: ReactNode }) {
  const t = useP4T();
  const block = variants[name];
  return (
    <section style={{ display: 'grid', gap: 'var(--space-2)', minInlineSize: 0 }}>
      <h2 style={{ ...labelText, display: 'flex', gap: 'var(--space-2)' }}>
        {t(`p4.show.${name}`)}
        <span translate="no" style={{ fontWeight: 'var(--weight-regular)' }}>
          {`${block.type} · v${block.v}`}
        </span>
      </h2>
      <div
        style={{
          border: 'var(--border-width-hairline) solid var(--border-hairline)',
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
          background: 'var(--surface-page)',
        }}
      >
        {children}
      </div>
    </section>
  );
}

export function ContentP4Show({ phone, part }: ContentP4ShowProps) {
  const t = useP4T();
  return (
    <div
      style={{
        minBlockSize: '100vh',
        display: 'grid',
        alignContent: 'start',
        gap: 'var(--space-8)',
        padding: phone ? 'var(--space-4)' : 'var(--space-10)',
        background: 'var(--surface-canvas)',
        fontFamily: 'var(--font-body)',
        color: 'var(--text-body)',
      }}
    >
      <header style={{ display: 'grid', gap: 'var(--space-1)' }}>
        <h1 style={titleText}>{t('p4.show.title')}</h1>
        <p style={mutedText}>{t('p4.show.sub')}</p>
      </header>
      {showParts[part].map((name) => (
        <Part key={name} name={name}>
          <SectionView block={variants[name]} phone={phone} />
        </Part>
      ))}
    </div>
  );
}
