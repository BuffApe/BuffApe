// The Templates tab (P3 "Content: templates as page previews"): each piece's templates drawn as a
// page preview from their own blocks, with "Start a draft from this", which opens the console's
// editor on a new draft. A piece not added yet says "Add <name> to use this" (decision 6).
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { EmptyState } from '../../../components/states.tsx';
import { Eyebrow, Foot, Mono, muted, Stack, small } from '../work/parts.tsx';
import { BlockScene } from './BlockScene.tsx';
import { card, cardFoot, grid, Name, sceneBox, usePieceName } from './parts.tsx';
import type { ContentTemplate, PieceKey } from './types.ts';

function TemplateCard({
  template,
  css,
  busy,
  onStart,
}: {
  template: ContentTemplate;
  css: string;
  busy?: boolean;
  onStart: () => void;
}) {
  const t = useT();
  return (
    <section style={card}>
      <div style={{ ...sceneBox, minHeight: '10rem' }}>
        <BlockScene html={template.html} css={css} label={template.label} />
      </div>
      <div style={cardFoot}>
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
          <Name>{template.label}</Name>
          <span style={small}>
            <Mono>{template.kind}</Mono> ·{' '}
            {t('studio.content.templates.blocks', { count: template.blocks })}
          </span>
        </span>
        <span>
          <Button variant="secondary" size="sm" icon="pencil" disabled={busy} onClick={onStart}>
            {t('studio.content.templates.start')}
          </Button>
        </span>
      </div>
    </section>
  );
}

export function TemplatesTab({
  templates,
  css,
  available,
  busy,
  onStart,
  onAdd,
}: {
  templates: readonly ContentTemplate[];
  css: string;
  available: readonly PieceKey[];
  busy?: boolean;
  onStart: (key: string) => void;
  onAdd: (piece: PieceKey) => void;
}) {
  const t = useT();
  const name = usePieceName();
  const pieces = [...new Set(templates.map((x) => x.piece))];
  // Pieces still to add that bring templates: Pages above all (decision 6).
  const missing = available.filter((p) => p === 'site' || p === 'blog');
  if (!templates.length && !missing.length)
    return <EmptyState title={t('studio.content.templates.none')} />;
  return (
    <Stack gap="var(--space-5)">
      {pieces.map((piece) => {
        const own = templates.filter((x) => x.piece === piece);
        return (
          <Stack key={piece} gap="var(--space-3)">
            <Eyebrow>
              {name(piece)} · {t('studio.content.templates.count', { count: own.length })}
            </Eyebrow>
            <div style={grid('18rem')}>
              {own.map((x) => (
                <TemplateCard
                  key={x.key}
                  template={x}
                  css={css}
                  busy={busy}
                  onStart={() => onStart(x.key)}
                />
              ))}
            </div>
          </Stack>
        );
      })}
      {missing.map((piece) => (
        <Stack key={piece} gap="var(--space-3)">
          <Eyebrow>{name(piece)}</Eyebrow>
          <section style={{ ...card, padding: 'var(--space-4)', gap: 'var(--space-2)' }}>
            <p style={muted}>{t(`studio.content.piece.${piece}.line`)}</p>
            <p style={small}>{t('studio.content.templates.notIn')}</p>
            <span>
              <Button variant="ghost" size="sm" icon="plus" onClick={() => onAdd(piece)}>
                {t('studio.content.templates.addFirst', { name: name(piece) })}
              </Button>
            </span>
          </section>
        </Stack>
      ))}
      <Foot icon="file-text">{t('studio.content.templates.foot')}</Foot>
    </Stack>
  );
}
