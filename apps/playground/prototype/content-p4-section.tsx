// Draft P4's section list: a site page is its blocks in order, each drawn by its own renderer
// (CT15 adds one renderer per block, at version 1). A block the release lacks draws nothing.
import type { Section } from './content-p4-data.ts';
import { PlansBlock } from './content-p4-plans.tsx';
import { Features, Hero, Steps } from './content-p4-sections.tsx';
import { BandBlock, Cards, Faq, Quote, TextBlock } from './content-p4-sections-more.tsx';

export function SectionView({ block, phone }: { block: Section; phone?: boolean }) {
  switch (block.type) {
    case 'hero':
      return <Hero block={block} phone={phone} />;
    case 'features':
      return <Features block={block} phone={phone} />;
    case 'steps':
      return <Steps block={block} phone={phone} />;
    case 'quote':
      return <Quote block={block} phone={phone} />;
    case 'faq':
      return <Faq block={block} phone={phone} />;
    case 'cards':
      return <Cards block={block} phone={phone} />;
    case 'band':
      return <BandBlock block={block} phone={phone} />;
    case 'text':
      return <TextBlock block={block} phone={phone} />;
    case 'plans':
      return <PlansBlock block={block} phone={phone} />;
    default:
      return null;
  }
}

export function Sections({ blocks, phone }: { blocks: readonly Section[]; phone?: boolean }) {
  return (
    <>
      {blocks.map((b) => (
        <SectionView key={b.id} block={b} phone={phone} />
      ))}
    </>
  );
}
