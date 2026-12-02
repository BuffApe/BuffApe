import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import { sceneHref } from '../../app/scene-address.ts';
import type { PanelMessage } from './panelLines.ts';

/** A link drawn as a secondary button: a 44 px target with the scene's name beside an eye. */
const linkStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'var(--space-2)',
  minBlockSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingInline: 'var(--space-4)',
  border: 'var(--border-width-control) solid var(--border-control)',
  borderRadius: 'var(--radius-control)',
  background: 'var(--surface-page)',
  color: 'var(--text-strong)',
  fontFamily: 'var(--font-body)',
  fontSize: 'var(--font-size-body)',
  fontWeight: 'var(--weight-medium)',
  lineHeight: 1.2,
  textDecoration: 'none',
  overflowWrap: 'anywhere',
} as const;

/** A turn that changed prototype scenes ends with links that open each in the preview. */
export function PanelScenes({
  scenes,
}: {
  scenes: NonNullable<NonNullable<PanelMessage['end']>['scenes']>;
}) {
  const t = useT();
  if (!scenes.length) return null;
  return (
    <nav
      aria-label={t('studio.frame.lines.scenes')}
      style={{ flexBasis: '100%', display: 'grid', gap: 'var(--space-2)' }}
    >
      <span style={captionText}>{t('studio.frame.lines.changed')}</span>
      <ul
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-2)',
        }}
      >
        {scenes.map((scene) => (
          <li key={scene.key} style={{ maxInlineSize: '100%' }}>
            <a
              href={sceneHref(scene.key)}
              aria-label={t('studio.frame.lines.openScene', { title: scene.title || scene.key })}
              style={linkStyle}
            >
              <Icon name="eye" size="var(--icon-md)" />
              <span translate="no">{scene.title || scene.key}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
