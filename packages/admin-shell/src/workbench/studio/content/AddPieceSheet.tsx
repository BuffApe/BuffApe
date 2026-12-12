// Adding a piece (P3 "Content: adding Blog"): what it is and what it adds (from the content plan's
// own description of each piece, since a piece not yet added can't be read), and the command to
// copy: the person runs it in a terminal in the product's folder and confirms what it grants; the
// piece shows here on the next reload. BuffCore's pieces hold no one's data outside the product
// and call no outside service.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { CopyButton } from '../../../components/CopyButton.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { Foot, muted, Stack } from '../work/parts.tsx';
import { usePieceName } from './parts.tsx';
import type { PieceKey } from './types.ts';

const block = {
  ...monoText,
  margin: 0,
  padding: 'var(--space-3) var(--space-4)',
  borderRadius: 'var(--radius-control)',
  background: 'var(--surface-sunken)',
  color: 'var(--text-strong)',
  overflowWrap: 'anywhere' as const,
};

/** The exact command that adds a piece. */
export const addCommand = (piece: PieceKey) => `pnpm ape add @buffcore/${piece}`;

type Row = 'kind' | 'blocks' | 'templates' | 'also' | 'starters';

/** What each piece adds, row by row; `starters` for a piece with templates. */
export const ADDS: Record<PieceKey, readonly Row[]> = {
  docs: ['kind', 'blocks', 'also'],
  blog: ['kind', 'also', 'starters'],
  site: ['kind', 'blocks', 'templates', 'starters'],
  publish: ['also'],
};

function Adds({ piece }: { piece: PieceKey }) {
  const t = useT();
  return (
    <dl
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(6rem, max-content) 1fr',
        gap: 'var(--space-2) var(--space-4)',
        margin: 0,
      }}
    >
      {ADDS[piece].map((row) => (
        <div key={row} style={{ display: 'contents' }}>
          <dt style={{ ...captionText, color: 'var(--text-muted)' }}>
            {t(`studio.content.adds.${row}`)}
          </dt>
          <dd style={{ ...bodyText, margin: 0 }}>
            {t(
              row === 'starters'
                ? 'studio.content.adds.startersLine'
                : `studio.content.adds.${piece}.${row}`,
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function AddPieceSheet({ piece, onClose }: { piece: PieceKey; onClose: () => void }) {
  const t = useT();
  const name = usePieceName()(piece);
  return (
    <Sheet
      title={t('studio.content.add')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('studio.content.addSheet.notNow')}
          </Button>
          <CopyButton
            size="md"
            text={addCommand(piece)}
            label={t('studio.content.addSheet.copy')}
            copiedLabel={t('studio.content.addSheet.copied')}
          />
        </>
      }
    >
      <Stack>
        <p style={{ ...bodyText, margin: 0 }}>{t(`studio.content.piece.${piece}.line`)}</p>
        <h3 style={{ margin: 0, color: 'var(--text-strong)' }}>
          {t('studio.content.addSheet.adds')}
        </h3>
        <Adds piece={piece} />
        <h3 style={{ margin: 0, color: 'var(--text-strong)' }}>
          {t('studio.content.addSheet.how')}
        </h3>
        <pre translate="no" style={block}>
          {addCommand(piece)}
        </pre>
        <p style={muted}>{t('studio.content.addSheet.then', { name })}</p>
        <Foot icon="shield-check">{t('studio.content.addSheet.none')}</Foot>
      </Stack>
    </Sheet>
  );
}
