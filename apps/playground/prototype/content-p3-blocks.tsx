// Draft P3: the blocks, each drawn with sample content as a page shows it, its version and how
// many live records use it (zero said plainly); a piece filter over them.
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { panelSurface } from '../../../packages/admin-shell/src/components/styles.ts';
import { Segmented } from '../../../packages/admin-shell/src/workbench/studio/frame/Segmented.tsx';
import {
  D,
  Foot,
  Mono,
  Row,
  Stack,
} from '../../../packages/admin-shell/src/workbench/studio/work/parts.tsx';
import { type BlockCard, type PieceId, pieces } from './content-p3-data.ts';
import { BlockSample } from './content-p3-samples.tsx';
import { ContentPage, grid, Name, Usage, Version } from './content-p3-ui.tsx';
import { useP3T } from './content-p3-words.ts';

const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';

export function BlocksPage({ piece, blocks }: { piece: PieceId; blocks: readonly BlockCard[] }) {
  const t = useP3T();
  const shown = (['docs', 'blog', 'publish'] as const).map((id) => ({
    id,
    name: pieces.find((p) => p.id === id)?.name ?? id,
  }));
  return (
    <ContentPage tab="blocks">
      <Row style={{ justifyContent: 'space-between' }}>
        <Segmented
          label={t('p3.blocks.piece')}
          value={piece}
          onChange={() => {}}
          options={shown.map((p) => ({ value: p.id, label: <D>{p.name}</D> }))}
        />
      </Row>
      <div style={grid('16rem')}>
        {blocks.map((b) => (
          <Block key={b.type} b={b} />
        ))}
      </div>
      <Foot icon="info">{t('p3.blocks.foot')}</Foot>
    </ContentPage>
  );
}

function Block({ b }: { b: BlockCard }) {
  const t = useP3T();
  return (
    <article
      style={{ ...panelSurface, display: 'grid', alignContent: 'start', overflow: 'hidden' }}
    >
      <div
        style={{
          padding: 'var(--space-4)',
          background: 'var(--surface-page)',
          borderBlockEnd: hairline,
          minBlockSize: '8.5rem',
          display: 'grid',
          alignContent: 'center',
        }}
      >
        <BlockSample id={b.sample} />
      </div>
      <Stack gap="var(--space-2)" style={{ padding: 'var(--space-3) var(--space-4)' }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Name>{b.name}</Name>
          <Version v={b.version} />
        </Row>
        <Mono>{b.type}</Mono>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <Usage live={b.live} drafts={b.drafts} noun="page" />
          {b.live > 0 && (
            <Button variant="ghost" size="sm">
              {t('p3.blocks.where')}
            </Button>
          )}
        </Row>
      </Stack>
    </article>
  );
}
