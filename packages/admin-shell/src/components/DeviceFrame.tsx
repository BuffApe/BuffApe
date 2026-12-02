// DeviceFrame: a page in an iframe at a device's true size, scaled down to fit the width there is.
// The embedded preview and the prototype viewer show the app in it.
import { FRAME_SIZES, type Frame } from '@buffcore/config';
import { useContext, useEffect, useRef, useState } from 'react';
import { FrameIsolation, isolatedFrameAllowed } from './frame-isolation.tsx';
import { panelSurface } from './styles.ts';

/** Frame sizes are shared with `ape prototype snapshot` (`@buffcore/config`). */
export type { Frame };

export interface DeviceFrameProps {
  src: string;
  frame: Frame;
  /** Names the iframe for screen readers, e.g. the scene's title. */
  title: string;
  /** The page's `window.name`; a new name loads the page again. */
  name?: string;
  /** The product's size for this frame (`frameSizes`); omitted, the preset's. */
  size?: { width: number; height: number };
  /** Studio tablet viewport; omitted keeps the existing configured frame size. */
  orientation?: 'portrait' | 'landscape';
}

export function DeviceFrame({ src, frame, size, title, name, orientation }: DeviceFrameProps) {
  const isolated = useContext(FrameIsolation);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number>();
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry?.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { width, height } =
    frame === 'tablet' && orientation
      ? orientation === 'landscape'
        ? { width: 1024, height: 768 }
        : { width: 768, height: 1024 }
      : (size ?? FRAME_SIZES[frame]);
  const scale = room ? Math.min(1, room / width) : 1;
  return (
    <div ref={box} style={{ inlineSize: '100%', minInlineSize: 0 }}>
      {/* A device has no reading direction: scale from its physical top-left corner. */}
      <div
        dir="ltr"
        style={{
          ...panelSurface,
          width: width * scale,
          height: height * scale,
          marginInline: 'auto',
          overflow: 'hidden',
          borderRadius: frame === 'phone' ? 'var(--radius-overlay)' : 'var(--radius-panel)',
        }}
      >
        {isolated && !isolatedFrameAllowed(src, location.href) ? (
          <p>{isolated.reason}</p>
        ) : (
          <iframe
            key={`${src} ${name ?? ''}`}
            src={src}
            name={name}
            title={title}
            data-frame={frame}
            sandbox={isolated ? 'allow-scripts allow-same-origin' : undefined}
            referrerPolicy={isolated ? 'no-referrer' : undefined}
            style={{
              width,
              height,
              border: 0,
              display: 'block',
              transform: `scale(${scale})`,
              transformOrigin: '0 0',
            }}
          />
        )}
      </div>
    </div>
  );
}
