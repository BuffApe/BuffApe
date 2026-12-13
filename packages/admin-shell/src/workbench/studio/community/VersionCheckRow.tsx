// Settings' one row for the version check (C3): on or off, saved in the local state for every
// product on this computer; `APE_UPDATE_CHECK=0` shows it off and locked.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Switch } from '../../../components/Switch.tsx';
import { useVersion } from './VersionProvider.tsx';

export function VersionCheckRow({ note }: { note: CSSProperties }) {
  const t = useT();
  const version = useVersion();
  const check = version?.answer?.check;
  if (!version || !check) return null;
  const locked = check === 'locked';
  return (
    <>
      <span style={{ paddingInline: 'var(--space-3)' }}>
        <Switch
          on={check === 'on'}
          disabled={locked}
          onChange={(on) => version.act({ action: 'check', on })}
          label={t('studio.version.check')}
        />
      </span>
      <p style={note}>{t(locked ? 'studio.version.check.locked' : 'studio.version.check.help')}</p>
    </>
  );
}
