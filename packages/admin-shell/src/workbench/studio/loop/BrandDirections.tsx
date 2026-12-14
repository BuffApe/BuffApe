import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { AppScene } from '../frame/RealApp.tsx';
import { brandFrom } from './BrandApproval.tsx';
import type { BrandSample } from './BrandPage.tsx';
import { cornerShape } from './corners.ts';
import { Peek } from './parts.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import type { Direction } from './types.ts';

function Swatches({ d }: { d: Direction }) {
  return (
    <span style={{ display: 'inline-flex', gap: 'var(--space-1)' }}>
      {d.colors.map((c) => (
        <span
          key={c.name}
          title={c.value}
          style={{
            width: 'var(--space-5)',
            height: 'var(--space-5)',
            borderRadius: 'var(--radius-sm)',
            background: c.value,
            border: 'var(--border-width-hairline) solid var(--border-default)',
          }}
        />
      ))}
    </span>
  );
}

function Quote({ d }: { d: Direction }) {
  return (
    <p
      translate="no"
      style={{
        margin: 0,
        fontFamily: 'var(--font-display)',
        fontSize: 'var(--font-size-body-lg)',
        color: 'var(--text-strong)',
      }}
    >
      “{d.line}”
    </p>
  );
}

const quiet = { margin: 0, fontWeight: 'var(--weight-regular)' } as const;
const bullet = /^(?:[-*+]|\d+[.)])\s+/;
const voiceLines = (voice: string) =>
  voice
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
/** Every card's voice line is cut to two lines, so the cards keep one length. */
const twoLines = {
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
} as const;

function Voice({ voice }: { voice: string }) {
  const t = useT();
  const lines = voiceLines(voice);
  const style = { ...bodyText, margin: 0, color: 'var(--text-muted)' };
  if (lines.length <= 1 && !bullet.test(lines[0] ?? '')) return <p style={style}>{voice}</p>;
  return (
    <ul
      aria-label={t('studio.loop.brand.voice')}
      style={{
        ...style,
        paddingInlineStart: 'var(--space-5)',
        display: 'grid',
        gap: 'var(--space-1)',
      }}
    >
      {lines.map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the design contract's static lines can repeat
        <li key={index}>{line.replace(bullet, '')}</li>
      ))}
    </ul>
  );
}

/**
 * The voice on a card: its first sentence, cut to two lines, with the whole guide behind "More about
 * this voice" when there is more. The step's Voice panel shows it whole after the pick.
 */
function CardVoice({ voice }: { voice: string }) {
  const t = useT();
  const lines = voiceLines(voice);
  const first = (lines[0] ?? '').replace(bullet, '');
  const lead = first.split(/(?<=[.!?])\s+/)[0] ?? first;
  const text = (
    <p style={{ ...bodyText, ...twoLines, margin: 0, color: 'var(--text-muted)' }}>{lead}</p>
  );
  if (lines.length <= 1 && lead === first) return text;
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      {text}
      <details>
        <summary style={{ ...captionText, cursor: 'pointer', color: 'var(--text-strong)' }}>
          {t('studio.loop.brand.voiceMore')}
        </summary>
        <div style={{ paddingBlockStart: 'var(--space-2)' }}>
          <Voice voice={voice} />
        </div>
      </details>
    </div>
  );
}

/** One of the three directions, shown by the real app in its own theme. */
function DirectionCard({
  d,
  scene,
  onPick,
  inUse,
}: {
  d: Direction;
  scene: string;
  onPick?: (id: string) => void;
  inUse?: boolean;
}) {
  const t = useT();
  return (
    <Panel>
      <Peek height="22rem">
        <AppScene
          scene={scene}
          title={d.name}
          theme={d.theme}
          preview={d.preview}
          empty={t('studio.loop.brand.emptyScreens', { page: t('studio.frame.page.dev') })}
        />
      </Peek>
      <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <h2
          translate="no"
          style={{ margin: 0, fontSize: 'var(--font-size-body)', color: 'var(--text-strong)' }}
        >
          {d.name}
        </h2>
        {inUse && (
          <Badge tone="success" icon="check">
            {t('studio.loop.brand.inUse')}
          </Badge>
        )}
        {d.theme === '' && (d.description ?? brandFrom(d.id, t)) && (
          <p style={{ ...captionText, ...quiet }}>{d.description ?? brandFrom(d.id, t)}</p>
        )}
        <Swatches d={d} />
      </div>
      {d.line && <Quote d={d} />}
      {d.voice && <CardVoice voice={d.voice} />}
      {d.type && d.radius !== undefined && (
        <p style={{ ...captionText, ...quiet }}>
          {t('studio.loop.brand.typeCorners', { type: d.type, shape: cornerShape(d.radius) })}
        </p>
      )}
      <ReasonButton disabled={!onPick} size="sm" variant="secondary" onClick={() => onPick?.(d.id)}>
        {t(inUse ? 'studio.loop.brand.backTo' : 'studio.loop.brand.start')}
      </ReasonButton>
    </Panel>
  );
}

export function Three({
  sample,
  onPick,
  inUse,
}: {
  sample: BrandSample;
  onPick?: (id: string) => void;
  inUse?: string;
}) {
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-4)',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))',
        alignItems: 'start',
      }}
    >
      {sample.directions.map((d) => (
        <DirectionCard
          key={d.id}
          d={d}
          scene={sample.proto.scenes.app}
          onPick={onPick}
          inUse={!!inUse && d.id === inUse}
        />
      ))}
    </div>
  );
}

/** The four colors of the direction, as they are, and the contrast they keep. */
export function ColorPanel({ d }: { d: Direction }) {
  const t = useT();
  return (
    <Panel title={t('studio.loop.brand.color')}>
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-3)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(6rem, 1fr))',
        }}
      >
        {d.colors.map((c) => (
          <span key={c.name} style={{ display: 'grid', gap: 'var(--space-1)' }}>
            <span
              style={{
                height: 'var(--space-10)',
                borderRadius: 'var(--radius-control)',
                background: c.value,
                border: 'var(--border-width-hairline) solid var(--border-default)',
              }}
            />
            <strong style={{ color: 'var(--text-strong)' }}>
              {t(`studio.loop.brand.token.${c.name}`)}
            </strong>
            <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
              {c.value}
            </span>
          </span>
        ))}
      </div>
      <p style={{ ...captionText, ...quiet }}>{t('studio.loop.brand.contrast')}</p>
    </Panel>
  );
}

/** Type and shape, and the voice, beside the color. */
export function ShapeAndVoice({ d }: { d: Direction }) {
  const t = useT();
  return (
    <>
      {d.type && d.radius !== undefined && (
        <Panel title={t('studio.loop.brand.shape')}>
          <p style={{ ...bodyText, margin: 0 }}>
            <strong>{d.type}</strong>
          </p>
          <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
            {t('studio.loop.brand.corners', { shape: cornerShape(d.radius) })}
          </p>
        </Panel>
      )}
      {d.voice && (
        <Panel title={t('studio.loop.brand.voice')}>
          {d.line && <Quote d={d} />}
          <Voice voice={d.voice} />
          {d.line && <p style={{ ...captionText, ...quiet }}>{t('studio.loop.brand.plain')}</p>}
        </Panel>
      )}
    </>
  );
}
