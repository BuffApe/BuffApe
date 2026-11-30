// The full-screen stage: Play (one device at a size, the real app) or Overview (every screen laid
// out, in order), with the person's marks drawn over what they mark.
import { useT } from '@buffcore/i18n/react';
import { Chip } from '../../../components/Chip.tsx';
import { captionText } from '../../../components/styles.ts';
import { AppScene, ConsoleScene } from '../frame/RealApp.tsx';
import type { FsView } from './fsViews.ts';
import { Peek, row } from './parts.tsx';
import type { FsMark, LoopSample } from './types.ts';

/** The marks over a screen: an area is a dashed box, a selection and a drawing are pinned. */
function Marks({ marks }: { marks: readonly FsMark[] }) {
  return (
    <>
      {marks.map((m) => (
        <span
          key={m.n}
          data-mark={m.kind}
          style={{
            position: 'absolute',
            insetInlineStart: `${m.at.x}%`,
            insetBlockStart: `${m.at.y}%`,
            width: m.at.w ? `${m.at.w}%` : undefined,
            height: m.at.h ? `${m.at.h}%` : undefined,
            border:
              m.kind === 'area'
                ? 'var(--border-width-selected) dashed var(--info-solid)'
                : m.kind === 'draw'
                  ? 'var(--border-width-selected) solid var(--info-solid)'
                  : undefined,
            background:
              m.kind === 'area'
                ? 'color-mix(in srgb, var(--info-solid) 12%, transparent)'
                : undefined,
            borderRadius: m.kind === 'draw' ? 'var(--radius-pill)' : undefined,
            pointerEvents: 'none',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              insetBlockStart: 'calc(var(--space-3) * -1)',
              insetInlineStart: 'calc(var(--space-3) * -1)',
              width: 'var(--space-6)',
              height: 'var(--space-6)',
              borderRadius: 'var(--radius-pill)',
              background: 'var(--info-solid)',
              color: 'var(--info-on-solid)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 'var(--font-size-caption)',
              fontWeight: 'var(--weight-bold)',
            }}
          >
            {m.n}
          </span>
        </span>
      ))}
    </>
  );
}

function Overview({ sample }: { sample: LoopSample }) {
  const t = useT();
  const { proto, journeys } = sample;
  const steps = journeys[0]?.journeys[0]?.steps ?? [];
  const cell = (scene: string, label: string, n?: number) => (
    <div key={`${scene}-${label}`} style={{ display: 'grid', gap: 'var(--space-2)', minWidth: 0 }}>
      <span style={{ ...row, ...captionText }}>
        {n !== undefined && <Chip size="sm">{n}</Chip>}
        <span>{label}</span>
      </span>
      <Peek height="13rem">
        <AppScene scene={scene} title={label} />
      </Peek>
    </div>
  );
  const grid = {
    display: 'grid',
    gap: 'var(--space-4)',
    gridTemplateColumns: 'repeat(auto-fill, minmax(8rem, 9.5rem))',
  } as const;
  return (
    <div style={{ display: 'grid', gap: 'var(--space-4)', padding: 'var(--space-4)' }}>
      <span style={captionText}>{steps.length > 0 && journeys[0]?.journeys[0]?.name}</span>
      <div style={grid}>{proto.stepScenes.map((s, i) => cell(s, steps[i] ?? s, i + 1))}</div>
      <span style={captionText}>{t('studio.loop.fs.otherScreens')}</span>
      <div style={grid}>{proto.others.map((o) => cell(o.scene, o.label))}</div>
    </div>
  );
}

export function FsStage({ sample, view }: { sample: LoopSample; view: FsView }) {
  const t = useT();
  const { proto, fs } = sample;
  if (view.mode === 'overview') return <Overview sample={sample} />;
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-3)',
        justifyItems: 'center',
        padding: 'var(--space-4)',
      }}
    >
      <p style={{ ...captionText, margin: 0 }}>
        {view.app === 'console'
          ? t('studio.loop.proto.show.console')
          : t('studio.loop.proto.show.patient')}
        {view.planning && ` · ${t(`studio.loop.fs.tool.${view.tool}`)}`}
      </p>
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: view.app === 'console' ? '52rem' : view.device === 'tablet' ? '34rem' : '18rem',
        }}
      >
        {view.app === 'console' ? (
          <ConsoleScene scene={proto.scenes.console} title={t('studio.loop.proto.show.console')} />
        ) : (
          <AppScene
            scene={
              view.device === 'tablet'
                ? proto.scenes.tablet
                : (proto.stepScenes[1] ?? proto.scenes.app)
            }
            frame={view.device === 'tablet' ? 'tablet' : 'phone'}
            title={t('studio.loop.proto.show.patient')}
          />
        )}
        {view.planning && <Marks marks={fs.marks} />}
      </div>
    </div>
  );
}
