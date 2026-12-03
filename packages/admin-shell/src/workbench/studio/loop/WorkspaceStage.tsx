// The workspace's stage: the shown app in its device, at the device's own size and zoomed to the
// room it has, with the line saying what you see above it and the journey's step bar under it.
// The customer app and the console are two frames: the hidden one stays loaded, so switching keeps
// each one's step and never reloads it.
import { isRtl } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import {
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import { NARROW_BELOW } from '../frame/layout.ts';
import { MarkHint } from '../marks/MarkHint.tsx';
import { ConsoleFrame } from './ConsoleFrame.tsx';
import type { ProtoView } from './protoView.ts';
import {
  type WorkspaceStage as Stage,
  useWorkspace,
  WorkspaceStageContext,
} from './workspace-state.tsx';

type Device = NonNullable<ProtoView['device']>;
type Orientation = NonNullable<ProtoView['orientation']>;
/** Each device's screen in CSS pixels, upright. */
export const DEVICE_SIZES: Record<Device, { w: number; h: number }> = {
  mobile: { w: 390, h: 844 },
  tablet: { w: 820, h: 1180 },
  desktop: { w: 1024, h: 640 },
};

export function deviceSize(device: Device, orientation: Orientation) {
  const { w, h } = DEVICE_SIZES[device];
  return device === 'tablet' && orientation === 'landscape' ? { w: h, h: w } : { w, h };
}

/** The zoom that fits the screen in the room (never above its own size); 1 where unmeasured. */
function useFit(w: number, h: number) {
  const room = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useLayoutEffect(() => {
    const el = room.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) setZoom(Math.min(width / w, height / h, 1));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [w, h]);
  return { room, zoom };
}

const COARSE = '(pointer: coarse)';
const watchPointer = (update: () => void) => {
  const list = globalThis.matchMedia?.(COARSE);
  list?.addEventListener('change', update);
  return () => list?.removeEventListener('change', update);
};
/** Whether a finger is the pointer, so the hint says tap rather than click. */
function useTouch() {
  return useSyncExternalStore(
    watchPointer,
    () => globalThis.matchMedia?.(COARSE).matches ?? false,
    () => false,
  );
}

const layer = { position: 'absolute', inset: 0 } as const;

// The bezel is drawn by a rule, so a page served before the frame measures its width draws a
// phone-wide studio's phone without one from the first paint (a tablet or desktop keeps it).
const bezel = `
[data-preview-device]:not([data-preview-device="unframed"]) {
  border: var(--border-width-panel) solid var(--border-default);
  border-radius: var(--radius-overlay);
  box-shadow: var(--shadow-panel);
}
[data-preview-device="mobile"] { border-radius: var(--radius-xl); }
@media (width < ${NARROW_BELOW}px) {
  [data-preview-device="mobile"]:not([data-prototype-layout-known] *) {
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
}`;

export function WorkspaceStage({
  device,
  orientation,
  narrow,
  app,
  where,
  partAt,
  show,
  below,
}: Pick<Stage, 'partAt' | 'show'> & {
  device: Device;
  orientation: Orientation;
  narrow: boolean;
  /** The customer app's frame, or what stands in for it. */
  app: ReactNode;
  where: Stage['where'];
  below?: ReactNode;
}) {
  const t = useT();
  const { locale } = useLocale();
  const space = useWorkspace();
  const touch = useTouch();
  // On a phone-wide studio a phone's app takes the page, without a bezel; a tablet or a desktop
  // is drawn in its bezel, zoomed to fit.
  const bare = narrow && device === 'mobile';
  const { w, h } = deviceSize(device, orientation);
  const fit = useFit(w, h);
  const zoom = bare ? 1 : fit.zoom;
  const [screen, setScreen] = useState<HTMLElement | null>(null);
  const stage = useMemo(
    (): Stage => ({
      tool: space.tool,
      app: space.app,
      device,
      orientation,
      screen,
      zoom,
      where,
      partAt,
      show,
    }),
    [space.tool, space.app, device, orientation, screen, zoom, where, partAt, show],
  );
  const shown = t(space.app === 'app' ? 'studio.workspace.app' : 'studio.workspace.console');
  return (
    <WorkspaceStageContext.Provider value={stage}>
      <div
        data-workspace-stage
        style={{
          display: 'grid',
          gridTemplateRows: 'auto minmax(0, 1fr) auto',
          gap: 'var(--space-3)',
          minBlockSize: 0,
          minInlineSize: 0,
          padding: bare
            ? 'var(--space-2) 0 0'
            : narrow
              ? 'var(--space-3)'
              : 'var(--space-4) var(--space-6)',
          backgroundImage: 'radial-gradient(var(--border-hairline) 1px, transparent 1px)',
          backgroundSize: 'var(--space-4) var(--space-4)',
        }}
      >
        <p
          data-workspace-where
          style={{
            ...captionText,
            margin: 0,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--space-2)',
            alignItems: 'center',
            justifyContent: 'center',
            // A phone's bare app takes the full width; the line keeps off the edges.
            paddingInline: bare ? 'var(--space-3)' : 0,
          }}
        >
          <Icon name={space.app === 'app' ? 'smartphone' : 'monitor'} size="var(--icon-sm)" />
          {t('studio.workspace.screen', {
            app: shown,
            screen: where.screen,
            device: t(`studio.workspace.device.${device}`),
          })}
          <MarkHint tool={space.tool} touch={touch} console={space.app === 'console'} />
        </p>
        <style>{bezel}</style>
        <div
          ref={fit.room}
          style={{ minBlockSize: 0, minInlineSize: 0, display: 'grid', placeItems: 'center' }}
        >
          <section
            data-preview-device={bare ? 'unframed' : device}
            aria-label={t('simple.frame')}
            style={{
              position: 'relative',
              boxSizing: 'content-box',
              inlineSize: bare ? '100%' : w * zoom,
              blockSize: bare ? '100%' : h * zoom,
              // Paint containment clips the scaled screen to the bezel without counting the
              // screen's own (unscaled) size as overflow.
              contain: 'paint',
              background: 'var(--surface-canvas)',
            }}
          >
            <div
              ref={setScreen}
              data-workspace-screen
              style={
                bare
                  ? layer
                  : {
                      ...layer,
                      inlineSize: w,
                      blockSize: h,
                      transform: `scale(${zoom})`,
                      // Scaled from the start corner, which the screen sits in.
                      transformOrigin: isRtl(locale) ? '100% 0' : '0 0',
                    }
              }
            >
              <div hidden={space.app !== 'app'} style={layer}>
                <div style={{ blockSize: '100%', overflow: 'auto' }}>{app}</div>
              </div>
              {space.consoleShown && (
                <div hidden={space.app !== 'console'} style={layer}>
                  {space.setup.console ?? <ConsoleFrame url={space.setup.consoleUrl} />}
                </div>
              )}
            </div>
            {space.setup.overlay}
          </section>
        </div>
        {below}
      </div>
    </WorkspaceStageContext.Provider>
  );
}
