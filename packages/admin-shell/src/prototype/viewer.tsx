// The prototype viewer at /prototype (development only): the working app, then every scene and
// flow in its frame, with switches for theme, mode, language and text scale.
import { frameSizes, type PrototypeConfig } from '@buffcore/config';
import { useT } from '@buffcore/i18n/react';
import type { Theme } from '@buffcore/tokens';
import { useState } from 'react';
import { ActionBar } from '../components/ActionBar.tsx';
import { AdminFrame, TopBar } from '../components/AdminFrame.tsx';
import { Button } from '../components/Button.tsx';
import { Chip } from '../components/Chip.tsx';
import { DeviceFrame } from '../components/DeviceFrame.tsx';
import { Page } from '../components/Page.tsx';
import { Rail } from '../components/Rail.tsx';
import { EmptyState } from '../components/states.tsx';
import { useNarrow } from '../use-narrow.ts';
import {
  appHomeUrl,
  type Look,
  localesOf,
  modesOf,
  type PrototypeScenes,
  sceneUrl,
} from './model.ts';
import { exportRoot } from './page.ts';
import { Switches } from './Switches.tsx';
import { useShown } from './shown.ts';
import { AppPage, railSections, sceneTitle } from './viewer-parts.tsx';

/** Marks the viewer's page; the production build check looks for it. */
export const VIEWER_MARKER = 'ape-prototype-viewer';

export interface ViewerProps {
  product: { name: string; locales: readonly string[]; prototype?: PrototypeConfig };
  prototype: PrototypeScenes;
  /** The product's theme, and every theme to switch between. */
  theme: Theme;
  themes: readonly Theme[];
  /**
   * Where the product's app runs: its scenes are at `<appUrl>/_scene` and its working app at
   * `<appUrl>/prototype`. `''` in a static export, whose app pages are at the site's root and
   * which has no app home to embed.
   */
  appUrl?: string;
  /** The product has a working prototype home at `<appUrl>/prototype`; the viewer opens on it. */
  home?: boolean;
}

function FlowBar({
  step,
  count,
  onStep,
}: {
  step: number;
  count: number;
  onStep: (step: number) => void;
}) {
  const t = useT();
  return (
    <ActionBar
      secondary={
        <Button variant="secondary" disabled={step === 0} onClick={() => onStep(step - 1)}>
          {t('admin.prototype.back')}
        </Button>
      }
      primary={
        <Button disabled={step === count - 1} onClick={() => onStep(step + 1)}>
          {t('admin.prototype.next')}
        </Button>
      }
    />
  );
}

export function Viewer({ product, prototype, theme, themes, appUrl, home = false }: ViewerProps) {
  const t = useT();
  const locales = localesOf(product.locales);
  const narrow = useNarrow(900);
  const openScenes = new URLSearchParams(globalThis.location?.search ?? '').has('scenes');
  const firstAppKey = prototype.scenes.find((scene) => scene.surface === 'app')?.key;
  const [shown, show] = useShown({
    theme: theme.key,
    mode: 'light',
    locale: locales[0] ?? 'en',
    ...(openScenes && firstAppKey ? { scene: firstAppKey } : {}),
  });
  const [railCollapsed, setRailCollapsed] = useState(narrow);

  // A static export (`appUrl: ''`) has no app to embed, and a product without the home keeps its
  // gallery (it was made before the home existed).
  const hasApp = Boolean(appUrl) && home;
  // A flow's current step, the chosen scene, or the first scene; with an app, the app until a
  // scene or a flow is chosen.
  const flow = prototype.flows.find((f) => f.key === shown.flow);
  const step = flow ? Math.min(Math.max(shown.step, 0), flow.steps.length - 1) : 0;
  const sceneKey = flow ? flow.steps[step]?.scene : shown.scene;
  const onApp = hasApp && !flow && !sceneKey;
  const key = sceneKey ?? (onApp ? undefined : prototype.scenes[0]?.key);
  const scene = prototype.scenes.find((s) => s.key === key);
  // The app itself is an app surface: its text scale follows the switch like an app scene's.
  const surfaceApp = onApp || scene?.surface === 'app';
  // The look, kept to what the chosen theme and the product offer. A scale picked in the menu
  // shows every app screen at it; until then a scene shows its own. Admin scenes stay at 1.
  const chosen = themes.find((th) => th.key === shown.theme) ?? theme;
  const modes = modesOf(chosen);
  const look: Look = {
    theme: chosen.key,
    mode: modes.includes(shown.mode) ? shown.mode : 'light',
    locale: locales.includes(shown.locale) ? shown.locale : (locales[0] ?? 'en'),
    ...(surfaceApp && shown.scale ? { scale: shown.scale } : {}),
  };
  const title = scene ? sceneTitle(t, look.locale, scene) : t('admin.prototype.title');
  const scale = surfaceApp ? (look.scale ?? scene?.scale ?? 1) : undefined;
  // Admin scenes beside the viewer: `/_scene` from `/prototype`; `/prototype/_scene` in an export.
  // An export's app scenes are at its root, wherever it is served (the root it names).
  const site = appUrl === '' ? exportRoot() : appUrl;
  const base = scene?.surface === 'admin' ? '.' : site;
  const src = scene && base !== undefined ? sceneUrl(base, scene.key, look) : undefined;
  // The working app's home, embedded in the display, language and scale; the app keeps the
  // product's theme (the theme switch is for scenes).
  const appSrc =
    onApp && appUrl
      ? appHomeUrl(appUrl, { mode: look.mode, locale: look.locale, scale: scale ?? 1 })
      : undefined;
  const current = flow ? `flow:${flow.key}` : onApp ? 'app' : scene && `scene:${scene.key}`;

  return (
    <div data-ape={VIEWER_MARKER}>
      <AdminFrame
        topBar={
          <TopBar
            product={product.name}
            env="development"
            railCollapsed={railCollapsed}
            onToggleRail={() => setRailCollapsed(!railCollapsed)}
          >
            <Switches
              look={look}
              themes={themes}
              modes={modes}
              // One language: no switch (the pseudo-locales stay reachable through the address).
              locales={product.locales.length > 1 ? locales : []}
              scale={scale}
              onChange={show}
            />
          </TopBar>
        }
        rail={
          <Rail
            label={t('admin.prototype.list')}
            sections={railSections(t, prototype, hasApp, look.locale)}
            {...(current ? { current } : {})}
            collapsed={railCollapsed}
            onGo={(id) => {
              if (id === 'app') {
                show({ scene: undefined, flow: undefined, step: 0 });
                return;
              }
              const target = id.slice(id.indexOf(':') + 1);
              if (id.startsWith('flow:')) show({ flow: target, scene: undefined, step: 0 });
              else show({ scene: target, flow: undefined, step: 0 });
            }}
          />
        }
      >
        {onApp && appSrc ? (
          <AppPage src={appSrc} home={appHomeUrl(appUrl ?? '')} />
        ) : (
          <Page
            title={flow?.title ?? title}
            crumbs={[t('admin.prototype.title')]}
            {...(flow
              ? {
                  sub: t('admin.prototype.step', {
                    step: step + 1,
                    count: flow.steps.length,
                    caption: flow.steps[step]?.caption ?? '',
                  }),
                  actionBar: (
                    <FlowBar
                      step={step}
                      count={flow.steps.length}
                      onStep={(n) => show({ step: n })}
                    />
                  ),
                }
              : {})}
            actions={
              scene && src ? (
                <>
                  <Chip size="sm">{t(`admin.prototype.frame.${scene.frame}`)}</Chip>
                  <a href={src} target="_blank" rel="noreferrer">
                    {t('admin.prototype.open')}
                  </a>
                </>
              ) : null
            }
          >
            {!scene ? (
              <EmptyState icon="layers" title={t('admin.prototype.empty')}>
                {t('admin.prototype.emptyBody')}
              </EmptyState>
            ) : src ? (
              <DeviceFrame
                src={src}
                frame={scene.frame}
                size={frameSizes(product)[scene.frame]}
                title={title}
              />
            ) : (
              <EmptyState icon="info" title={t('admin.prototype.noApp')} />
            )}
          </Page>
        )}
      </AdminFrame>
    </div>
  );
}
