// The viewer's rail groups and its full-bleed App view: parts of the viewer at /prototype, which
// owns the switches, the flow bar and the page (PROTOTYPE.md).
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import type { RailSection } from '../components/Rail.tsx';
import { bodyText } from '../components/styles.ts';
import type { PrototypeScene, PrototypeScenes } from './model.ts';

/** The scene's catalog title in the preview language, with its saved title as fallback. */
export function sceneTitle(t: T, locale: string, scene: PrototypeScene): string {
  const key = `prototype.${scene.key}.title`;
  const title = t(key, { lng: locale });
  return title === key ? scene.title : title;
}

/** The rail: the working app, the app scenes by their group, the admin scenes and the flows. */
export function railSections(
  t: T,
  { scenes, flows }: PrototypeScenes,
  hasApp: boolean,
  locale: string,
): RailSection[] {
  const items = (surface: PrototypeScene['surface']) =>
    scenes
      .filter((s) => s.surface === surface)
      .map((s) => ({
        id: `scene:${s.key}`,
        label: sceneTitle(t, locale, s),
        icon: surface === 'app' ? ('layers' as const) : ('sliders-horizontal' as const),
      }));
  // App scenes by their group, in first appearance order: a product can put its own screens
  // ("Notes") before the reference scenes. A scene without one joins the surface's own group.
  const appGroups = new Map<string, PrototypeScene[]>();
  for (const scene of scenes.filter((s) => s.surface === 'app')) {
    const title = scene.group ?? t('admin.prototype.appScenes');
    const list = appGroups.get(title);
    if (list) list.push(scene);
    else appGroups.set(title, [scene]);
  }
  const appSections: RailSection[] = [...appGroups].map(([title, groupScenes], index) => ({
    key: `app-${index}`,
    title,
    items: groupScenes.map((s) => ({
      id: `scene:${s.key}`,
      label: sceneTitle(t, locale, s),
      icon: 'layers' as const,
    })),
  }));
  const sections: RailSection[] = [
    ...(hasApp
      ? [
          {
            key: 'the-app',
            title: t('admin.prototype.app'),
            items: [{ id: 'app', label: t('admin.prototype.appItem'), icon: 'play' as const }],
          },
        ]
      : []),
    ...appSections,
    { key: 'admin', title: t('admin.prototype.adminScenes'), items: items('admin') },
    {
      key: 'flows',
      title: t('admin.prototype.flows'),
      items: flows.map((f) => ({
        id: `flow:${f.key}`,
        label: f.title,
        icon: 'list-checks' as const,
      })),
    },
  ];
  return sections.filter((s) => s.items.length > 0);
}

/** The working app alone, filling the page: its embedded home, with no device frame around it. */
export function AppPage({ src, home }: { src: string; home: string }) {
  const t = useT();
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateRows: 'auto minmax(0, 1fr)',
        height: '100%',
        minWidth: 0,
      }}
    >
      <header
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-2)',
          padding: 'var(--space-5) var(--space-6) var(--space-4)',
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}
        >
          <h1
            style={{
              margin: 0,
              flex: '1 1 auto',
              minWidth: 0,
              fontFamily: 'var(--font-display)',
              fontSize: 'var(--font-size-heading-3)',
              lineHeight: 'var(--line-height-heading-3)',
              fontWeight: 'var(--weight-heading)',
              letterSpacing: 'var(--tracking-tight)',
              color: 'var(--text-strong)',
              overflowWrap: 'anywhere',
            }}
          >
            {t('admin.prototype.app')}
          </h1>
          <a href={home} target="_blank" rel="noreferrer">
            {t('admin.prototype.appOpen')}
          </a>
        </div>
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
          {t('admin.prototype.appNote')}
        </span>
      </header>
      <iframe
        title={t('admin.prototype.app')}
        src={src}
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
      />
    </div>
  );
}
