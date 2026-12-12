// A non-text block inside the editor: the image as its picture and alt text, a block this release
// can't show as P1's refused block, any other as its name and settings at a glance. Its settings
// are edited in the panel (`SettingsPanel`); here it is only drawn and selected.
import { useT } from '@buffcore/i18n/react';
import { type NodeViewProps, NodeViewWrapper } from '@tiptap/react';
import { createContext, useContext } from 'react';
import {
  captionText,
  Data,
  MediumPicture,
  MissingBlock,
  monoText,
  panelSurface,
} from '../parts.tsx';
import type { BlockAttrs } from './convert.ts';

/** A block's name in the person's language, by type (its `labelKey`, else its type). */
export const BlockLabels = createContext<(type: string) => string>((type) => type);

function ImageBlock({ uploadId, alt }: { uploadId?: string; alt?: string }) {
  const t = useT();
  return (
    <figure style={{ margin: 0, display: 'grid', gap: 'var(--space-2)' }}>
      <MediumPicture uploadId={uploadId} />
      <figcaption style={captionText}>
        {!uploadId ? (
          t('publish.admin.block.noImage')
        ) : alt ? (
          <Data>{alt}</Data>
        ) : (
          t('publish.admin.block.noAlt')
        )}
      </figcaption>
    </figure>
  );
}

/** The block's settings in one line each, as written. */
function Summary({ settings }: { settings: Record<string, unknown> }) {
  const entries = Object.entries(settings).slice(0, 4);
  return (
    <span style={{ display: 'grid', gap: 'var(--space-1)' }}>
      {entries.map(([key, value]) => (
        <span key={key} style={{ ...monoText, overflowWrap: 'anywhere' }}>
          <Data>
            {key}: {typeof value === 'string' ? value : JSON.stringify(value)}
          </Data>
        </span>
      ))}
    </span>
  );
}

export function FormBlockView({ node }: NodeViewProps) {
  const label = useContext(BlockLabels);
  const attrs = node.attrs as BlockAttrs;
  const s = attrs.settings ?? {};
  return (
    <NodeViewWrapper data-drag-handle="" contentEditable={false}>
      {attrs.refused ? (
        <MissingBlock name={label(attrs.type)} />
      ) : attrs.type === 'image' ? (
        <ImageBlock
          uploadId={typeof s.uploadId === 'string' ? s.uploadId : undefined}
          alt={typeof s.alt === 'string' ? s.alt : undefined}
        />
      ) : (
        <div
          style={{
            ...panelSurface,
            boxShadow: 'none',
            display: 'grid',
            gap: 'var(--space-1)',
            padding: 'var(--space-3) var(--space-4)',
          }}
        >
          <span style={captionText}>{label(attrs.type)}</span>
          <Summary settings={s} />
        </div>
      )}
    </NodeViewWrapper>
  );
}
