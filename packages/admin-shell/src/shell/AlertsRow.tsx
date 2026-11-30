// The operator menu's alerts (BR4): how this operator hears about incidents. Urgent comes at once
// by email and push (where pages come), one notice per incident and one on recovery; the digest is
// one email a day. Each switch saves on its own. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { Switch } from '../components/Switch.tsx';
import { captionText } from '../components/styles.ts';
import { toneVars } from '../components/tone.ts';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 } as const;
const column = { display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' } as const;

export interface AlertsRowProps {
  urgent: boolean;
  digest: boolean;
  onUrgent: (on: boolean) => void;
  onDigest: (on: boolean) => void;
  /** The last change didn't save; the switch is back as it was. */
  failed?: boolean;
}

export function AlertsRow({ urgent, digest, onUrgent, onDigest, failed }: AlertsRowProps) {
  const t = useT();
  return (
    <fieldset style={{ ...column, gap: 'var(--space-2)', border: 0, margin: 0, padding: 0 }}>
      <legend style={{ ...captionText, padding: 0 }}>{t('admin.menu.alerts.title')}</legend>
      <div style={column}>
        <Switch on={urgent} onChange={onUrgent} label={t('admin.menu.alerts.urgent')} />
        <p style={caption}>{t('admin.menu.alerts.urgentHelp')}</p>
      </div>
      <div style={column}>
        <Switch on={digest} onChange={onDigest} label={t('admin.menu.alerts.digest')} />
        <p style={caption}>{t('admin.menu.alerts.digestHelp')}</p>
      </div>
      {!urgent && !digest && <p style={caption}>{t('admin.menu.alerts.none')}</p>}
      {failed && (
        <p role="alert" style={{ ...caption, color: toneVars('error').ink }}>
          {t('admin.menu.alerts.failed')}
        </p>
      )}
    </fieldset>
  );
}
