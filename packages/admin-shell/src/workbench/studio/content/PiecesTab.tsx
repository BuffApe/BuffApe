// The Pieces tab: the pieces in the product with their kinds, blocks, templates and records, and the
// pieces BuffCore knows that aren't in yet; with none in, the empty state offers all four (P3).
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText } from '../../../components/styles.ts';
import { Foot, hairline, muted, Stack, small } from '../work/parts.tsx';
import { card, grid, Name, UsageLine, usePieceName, Version } from './parts.tsx';
import type { ContentAnswer, ContentPiece, PieceKey } from './types.ts';

const known = (key: string): key is PieceKey => ['docs', 'blog', 'site', 'publish'].includes(key);

/** No piece yet: the four BuffCore knows, each with its line and its Add. */
export function NoPieces({ onAdd }: { onAdd: (piece: PieceKey) => void }) {
  const t = useT();
  const name = usePieceName();
  return (
    <Stack gap="var(--space-4)">
      <Stack gap="var(--space-1)">
        <h2 style={{ margin: 0, fontSize: 'var(--font-size-title)', color: 'var(--text-strong)' }}>
          {t('studio.content.empty.title')}
        </h2>
        <p style={muted}>{t('studio.content.empty.line')}</p>
      </Stack>
      <div style={grid('18rem')}>
        {(['docs', 'blog', 'site', 'publish'] as const).map((key) => (
          <section key={key} style={{ ...card, padding: 'var(--space-4)', gap: 'var(--space-3)' }}>
            <Name>{name(key)}</Name>
            <p style={{ ...bodyText, margin: 0 }}>{t(`studio.content.piece.${key}.line`)}</p>
            {key === 'publish' && <p style={small}>{t('studio.content.empty.base')}</p>}
            <span style={{ marginBlockStart: 'auto' }}>
              <Button
                icon="plus"
                size="sm"
                variant={key === 'publish' ? 'ghost' : 'secondary'}
                onClick={() => onAdd(key)}
              >
                {t('studio.content.addNamed', { name: name(key) })}
              </Button>
            </span>
          </section>
        ))}
      </div>
      <Foot icon="plus">{t('studio.content.empty.foot')}</Foot>
    </Stack>
  );
}

function PieceRow({
  piece,
  version,
  onOpen,
}: {
  piece: ContentPiece;
  version?: string | null;
  onOpen: () => void;
}) {
  const t = useT();
  const name = usePieceName();
  return (
    <li
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--space-3) var(--space-6)',
        padding: 'var(--space-4)',
        borderBlockStart: hairline,
      }}
    >
      <div style={{ flex: '2 1 18rem', display: 'grid', gap: 'var(--space-2)', minWidth: 0 }}>
        <span
          style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}
        >
          <Name>{name(piece.key)}</Name>
          {version && <Version v={version} />}
          {piece.key === 'publish' && <Badge>{t('studio.content.pieces.base')}</Badge>}
        </span>
        <p style={small}>
          {known(piece.key)
            ? t(`studio.content.piece.${piece.key}.line`)
            : t('studio.content.piece.other')}
        </p>
        <span
          style={{
            display: 'flex',
            alignItems: 'end',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
          }}
        >
          <UsageLine usage={piece.usage} noun="record" />
          <Button variant="ghost" size="sm" icon="chevron-right" onClick={onOpen}>
            {t('studio.content.open')}
          </Button>
        </span>
      </div>
      <p style={{ ...small, flex: '1 1 12rem' }}>
        {t('studio.content.pieces.counts', {
          kinds: piece.kinds.length,
          blocks: piece.blocks,
          templates: piece.templates,
        })}
      </p>
    </li>
  );
}

export function PieceList({
  answer,
  onOpen,
  onAdd,
}: {
  answer: ContentAnswer;
  onOpen: (piece: string) => void;
  onAdd: (piece: PieceKey) => void;
}) {
  const t = useT();
  const name = usePieceName();
  const pieces = answer.content?.pieces ?? [];
  const version = (key: string) => answer.installed.find((p) => p.key === key)?.version;
  // The base last: it is what the others build on.
  const shown = [
    ...pieces.filter((p) => p.key !== 'publish'),
    ...pieces.filter((p) => p.key === 'publish'),
  ];
  return (
    <Stack gap="var(--space-4)">
      <Panel title={t('studio.content.pieces.in', { count: shown.length })} flush>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {shown.map((piece) => (
            <PieceRow
              key={piece.key}
              piece={piece}
              version={version(piece.key)}
              onOpen={() => onOpen(piece.key)}
            />
          ))}
        </ul>
      </Panel>
      {answer.available.length > 0 && (
        <p
          style={{
            ...small,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 'var(--space-1)',
          }}
        >
          {t('studio.content.pieces.more')}
          {answer.available.map((key) => (
            <Button key={key} variant="ghost" size="sm" onClick={() => onAdd(key)}>
              {name(key)}
            </Button>
          ))}
        </p>
      )}
    </Stack>
  );
}
