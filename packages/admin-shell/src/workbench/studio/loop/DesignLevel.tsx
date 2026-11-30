import { useT } from '@buffcore/i18n/react';
import { captionText } from '../../../components/styles.ts';
import type { Level } from '../types.ts';
import { Seal } from './parts.tsx';

/** Explains the effective development level; never enables an approval action. */
export function DesignLevel({
  level,
  named = false,
  needsRight = false,
}: {
  level?: Level;
  named?: boolean;
  needsRight?: boolean;
}) {
  const t = useT();
  const effective = level;
  // The viewer's missing right replaces only the "You approve" seal (guide, review, lead). A
  // named-person rule, an unknown level and Autopilot (the agent may approve) keep their own.
  const only =
    needsRight &&
    !named &&
    (effective === 'guide' || effective === 'review' || effective === 'lead');
  const seal = named
    ? 'studio.level.people'
    : effective === undefined
      ? 'studio.level.sealUnknown'
      : effective === 'auto'
        ? 'studio.level.agentSeal'
        : only
          ? 'studio.level.only'
          : 'studio.level.youSeal';
  return (
    <div style={{ ...captionText, display: 'grid', gap: 'var(--space-2)' }}>
      <span>
        <Seal>{t(seal)}</Seal>
      </span>
      <p style={{ margin: 0 }}>
        {t(
          only
            ? 'studio.level.boundary'
            : named
              ? 'studio.level.named'
              : `studio.level.design.${effective ?? 'unknown'}`,
        )}
      </p>
      {!named && <p style={{ margin: 0 }}>{t('studio.level.named')}</p>}
    </div>
  );
}
