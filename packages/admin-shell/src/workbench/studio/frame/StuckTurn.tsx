import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import { ReportThis } from '../community/ReportThis.tsx';
import { useErrorShown } from '../community/usage-api.ts';
import type { TurnControls } from './panelControls.ts';

/** Clear is the only control allowed to send confirmation. */
export function StuckTurn({ agent, turn }: { agent: string; turn: TurnControls }) {
  const t = useT();
  useErrorShown('agent', 'timeout');
  return (
    <li style={{ position: 'sticky', insetBlockEnd: 0 }}>
      <Banner
        tone="attention"
        icon="circle-help"
        title={t('studio.frame.turn.stuck.title', { agent })}
      >
        {turn.stuck && <p style={{ margin: 0 }}>{turn.stuck}</p>}
        <p style={{ margin: 0 }}>{t('studio.frame.turn.stuck.why')}</p>
        <p style={{ margin: 0 }}>{t('studio.frame.turn.stuck.do', { agent })}</p>
        <p style={{ margin: 0 }}>{t('studio.frame.turn.stuck.what')}</p>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <Button
            size="sm"
            variant="secondary"
            disabled={turn.stopping || !turn.onStop}
            onClick={() => turn.onStop?.(true)}
          >
            {t('studio.frame.turn.stuck.clear')}
          </Button>
          <Button size="sm" variant="ghost" disabled={turn.stopping} onClick={turn.onWait}>
            {t('studio.frame.turn.stuck.wait')}
          </Button>
          <ReportThis area="agent" code="timeout" message={turn.stuck} />
        </span>
      </Banner>
    </li>
  );
}

export function ClearedLine() {
  const t = useT();
  return (
    <li style={{ ...captionText, display: 'flex', gap: 'var(--space-1)', alignItems: 'center' }}>
      <Icon name="circle-alert" size="var(--icon-sm)" />
      {t('studio.frame.turn.stuck.cleared')}
    </li>
  );
}
