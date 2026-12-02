import { useLocale, useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import { PanelScenes } from './PanelScenes.tsx';
import type { TurnControls } from './panelControls.ts';
import { type PanelMessage, turnTime } from './panelLines.ts';

export function PanelEnd({
  end,
  agent,
  showUnsaved,
  save,
}: {
  end: NonNullable<PanelMessage['end']>;
  agent: string;
  showUnsaved?: boolean;
  save?: TurnControls['save'];
}) {
  const t = useT();
  const { locale } = useLocale();
  const refused = end.refused ?? 0;
  const count = save?.result ? save.result.count : end.unsaved?.count;
  return (
    <li
      style={{
        ...captionText,
        display: 'flex',
        gap: 'var(--space-1)',
        alignItems: 'center',
        fontWeight: 'var(--weight-regular)',
        flexWrap: 'wrap',
      }}
    >
      <Icon
        name={end.failed ? 'triangle-alert' : refused > 0 ? 'lock' : 'check'}
        size="var(--icon-sm)"
      />
      <span>
        {t(end.failed ? 'studio.frame.lines.endFailed' : 'studio.frame.lines.end', {
          time: turnTime(end.seconds, locale),
        })}
      </span>
      {refused > 0 && (
        <span>· {t('studio.frame.lines.endRefused', { count: refused, agent })}</span>
      )}
      {end.scenes && <PanelScenes scenes={end.scenes} />}
      {showUnsaved && end.unsaved && count !== 0 && (
        <>
          <span role="status">
            {count === undefined
              ? t('studio.frame.lines.saveUnreadable')
              : t('studio.frame.lines.unsaved', { count })}
          </span>
          {save && (
            <Button size="sm" variant="secondary" loading={save.saving} onClick={save.onSave}>
              {t('studio.loop.planning.save.button')}
            </Button>
          )}
        </>
      )}
    </li>
  );
}

export function PanelWarning({ text }: { text: string }) {
  return (
    <li>
      <Banner tone="attention" icon="triangle-alert" title={text} />
    </li>
  );
}
