// The product's real apps inside the studio, never a drawn copy: the web app's own scene page and the
// console's own scene page, in a DeviceFrame, in the look the studio is in. Where the web app runs
// is a prop of the scene (`appUrl`), given through `AppUrl`; without it the place is drawn empty.
import { sceneUrl } from '@buffcore/config';
import { useLocale, useT } from '@buffcore/i18n/react';
import { createContext, type ReactNode, useContext, useState } from 'react';
import {
  DeviceFrame,
  type DeviceFrameProps,
  type Frame,
} from '../../../components/DeviceFrame.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { pageMode } from './layout.ts';

const AppUrlContext = createContext<string>('');

/** Tells the apps below where the product's web app runs (its development address). */
export function AppUrl({ url, children }: { url?: string; children: ReactNode }) {
  return (
    <AppUrlContext.Provider value={(url ?? '').replace(/\/+$/, '')}>
      {children}
    </AppUrlContext.Provider>
  );
}

/** The mode the page is in, as a scene page asks for it. */
function useMode(): string {
  return useState(() => pageMode() ?? 'light')[0];
}

/** Where an app would be, when no address was given. */
function NoApp({ title, empty }: { title: string; empty?: string }) {
  const t = useT();
  return (
    <section
      aria-label={title}
      style={{
        display: 'grid',
        placeItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-6)',
        minHeight: '13rem',
        boxSizing: 'border-box',
        textAlign: 'center',
        border: 'var(--border-width-hairline) dashed var(--border-control)',
        borderRadius: 'var(--radius-panel)',
        color: 'var(--text-muted)',
      }}
    >
      <Icon name="smartphone" size="var(--icon-lg)" />
      {empty ? (
        <p style={{ ...bodyText, margin: 0 }}>{empty}</p>
      ) : (
        <>
          <span style={{ ...bodyText, color: 'var(--text-body)' }}>
            {t('studio.frame.app.none')}
          </span>
          <span style={captionText}>{t('studio.frame.app.start')}</span>
        </>
      )}
    </section>
  );
}

/** One of the web app's scenes at a device's size, scaled to the room it has. */
export function AppScene({
  scene,
  title,
  frame = 'phone',
  theme,
  preview,
  orientation,
  empty,
}: {
  scene: string;
  title: string;
  frame?: Frame;
  orientation?: DeviceFrameProps['orientation'];
  /** A theme to draw it in, when the studio is showing one (the brand directions). */
  theme?: string;
  /** A look to draw before it is the theme: the JSON of its change from a starter. */
  preview?: string;
  /** The caller's translated words for an empty preview. */
  empty?: string;
}) {
  const appUrl = useContext(AppUrlContext);
  const { locale } = useLocale();
  const mode = useMode();
  if (!appUrl) return <NoApp title={title} empty={empty} />;
  return (
    <DeviceFrame
      src={sceneUrl(appUrl, scene, { theme: theme ?? '', mode, locale, preview })}
      frame={frame}
      orientation={orientation}
      title={title}
    />
  );
}

/** One of the console's scenes (the console runs beside this page): the whole console, scaled. */
export function ConsoleScene({
  scene,
  title,
  url = '',
  frame = 'admin',
  orientation,
}: {
  scene: string;
  title: string;
  url?: string;
  frame?: Frame;
  orientation?: DeviceFrameProps['orientation'];
}) {
  const { locale } = useLocale();
  const mode = useMode();
  return (
    <DeviceFrame
      src={sceneUrl(url.replace(/\/+$/, ''), scene, { theme: '', mode, locale })}
      frame={frame}
      orientation={orientation}
      title={title}
    />
  );
}
