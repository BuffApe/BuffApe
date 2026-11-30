import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { toneVars } from '../../../components/tone.ts';
import { Mono, Stack } from '../work/parts.tsx';
import { type Prerequisite, settled } from './release-prerequisites.ts';

const failed = (p: Prerequisite) => p.reason === 'failed' || p.reason === 'snapshotFailed';

export function ReleasePrerequisites({
  rows,
  main,
}: {
  rows: readonly Prerequisite[];
  main?: string;
}) {
  const t = useT();
  const sorted = [...rows].sort((a, b) => Number(failed(b)) - Number(failed(a)));
  return (
    <Panel title={t('studio.release.prerequisites')}>
      <Stack>
        <span>{t('studio.release.main')}</span>
        <Mono>{main || t('admin.status.unknown')}</Mono>
        <dl style={{ display: 'grid', gap: 'var(--space-3)', margin: 0 }}>
          {sorted.map((p) => {
            const passed = settled(p.reason);
            const running = p.reason === 'running' || p.reason === 'snapshotRunning';
            const tone = failed(p) ? 'error' : passed ? 'success' : running ? 'info' : 'attention';
            const colors = toneVars(tone);
            return (
              <div
                key={p.key}
                data-prerequisite={p.key}
                data-result={p.reason}
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 'var(--space-2)',
                  padding: 'var(--space-3)',
                  color: colors.ink,
                  background: colors.tint,
                  border: `var(--border-width-hairline) solid ${colors.border}`,
                  borderRadius: 'var(--radius-control)',
                  overflowWrap: 'anywhere',
                  minInlineSize: 0,
                }}
              >
                <dt
                  style={{
                    display: 'inline-flex',
                    alignItems: 'baseline',
                    gap: 'var(--space-2)',
                    fontWeight: 'var(--weight-semibold)',
                  }}
                >
                  <Icon
                    name={
                      passed
                        ? 'circle-check'
                        : failed(p)
                          ? 'circle-alert'
                          : running
                            ? 'loader-circle'
                            : 'circle-help'
                    }
                  />
                  {t(`studio.release.key.${p.key}`)}
                </dt>
                <dd style={{ margin: 0, minInlineSize: 0 }}>
                  {t(`studio.release.reason.${p.reason}`)}
                </dd>
              </div>
            );
          })}
        </dl>
      </Stack>
    </Panel>
  );
}
