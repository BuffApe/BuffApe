// The Blocks tab (P3 "Content: Docs' blocks"): each piece's blocks drawn with sample content by
// their real renderers, with their version and how many live records use each (zero plainly); a
// block whose code is ahead of the stored data says so and opens its change.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Segmented } from '../frame/Segmented.tsx';
import { Foot, Mono, muted, Stack, small } from '../work/parts.tsx';
import { BlockScene } from './BlockScene.tsx';
import {
  card,
  cardFoot,
  grid,
  Name,
  sceneBox,
  UsageLine,
  usePieceName,
  Version,
} from './parts.tsx';
import type { ContentBlock } from './types.ts';

/** The piece's name for a block (its `labelKey`), else its type's last part. */
export const blockName = (b: ContentBlock) =>
  (b.label && b.label !== b.labelKey ? b.label : undefined) ??
  b.type.slice(b.type.indexOf('.') + 1).replace(/_/g, ' ');

export function BlockCard({
  block,
  css,
  onChange,
}: {
  block: ContentBlock;
  css: string;
  onChange: () => void;
}) {
  const t = useT();
  const change = block.change;
  return (
    <section style={card}>
      <div style={sceneBox}>
        {block.html ? (
          <BlockScene html={block.html} css={css} label={blockName(block)} />
        ) : (
          <p style={muted}>{t('studio.content.blocks.noSample')}</p>
        )}
      </div>
      <div style={cardFoot}>
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
          <Name style={{ textTransform: 'capitalize' }}>{blockName(block)}</Name>
          <Version v={block.version} />
        </span>
        <Mono>{block.type}</Mono>
        <UsageLine usage={block.usage} noun="page" />
        {change && (
          <span
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 'var(--space-2)',
              alignItems: 'center',
            }}
          >
            <span style={small}>
              {t('studio.content.blocks.ahead', { to: change.to, count: change.total })}
            </span>
            <Button variant="secondary" size="sm" icon="chevron-right" onClick={onChange}>
              {t('studio.content.open')}
            </Button>
          </span>
        )}
      </div>
    </section>
  );
}

export function BlocksTab({
  blocks,
  css,
  piece,
  onPiece,
  onChange,
}: {
  blocks: readonly ContentBlock[];
  css: string;
  piece?: string;
  onPiece: (piece: string) => void;
  onChange: (type: string) => void;
}) {
  const t = useT();
  const name = usePieceName();
  const pieces = [...new Set(blocks.map((b) => b.piece))].sort((a, b) =>
    a === 'publish' ? 1 : b === 'publish' ? -1 : 0,
  );
  const shown = piece && pieces.includes(piece) ? piece : pieces[0];
  return (
    <Stack gap="var(--space-4)">
      {pieces.length > 1 && (
        <span>
          <Segmented
            label={t('studio.content.blocks.piece')}
            value={shown ?? ''}
            options={pieces.map((p) => ({ value: p, label: name(p) }))}
            onChange={onPiece}
          />
        </span>
      )}
      <div style={grid('18rem')}>
        {blocks
          .filter((b) => b.piece === shown)
          .map((b) => (
            <BlockCard key={b.type} block={b} css={css} onChange={() => onChange(b.type)} />
          ))}
      </div>
      <Foot icon="info">{t('studio.content.blocks.foot')}</Foot>
    </Stack>
  );
}
