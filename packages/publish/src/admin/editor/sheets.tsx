// What opens over the editor, moved from draft P1: scheduling a day and time in the person's own
// time zone, and a writer's request to an editor with an optional note.
import { Button, Icon, Sheet, TextArea, TextField } from '@buffcore/admin-shell';
import { useLocale, useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { bodyText, captionText, MARK, WithData } from '../parts.tsx';

const pad = (n: number) => String(n).padStart(2, '0');
/** A day and a time in the browser's time zone, as an instant (null when not a time). */
export function instantOf(day: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{1,2}:\d{2}$/.test(time)) return null;
  const at = new Date(`${day}T${time.padStart(5, '0')}`);
  return Number.isNaN(+at) ? null : at;
}

export function ScheduleSheet(props: {
  onSchedule: (at: Date) => void;
  onClose: () => void;
  busy?: boolean;
}) {
  const t = useT();
  const { locale } = useLocale();
  const start = new Date(Date.now() + 86_400_000);
  const [day, setDay] = useState(
    `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
  );
  const [time, setTime] = useState('09:00');
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const at = instantOf(day, time);
  const zoneName =
    new Intl.DateTimeFormat(locale, { timeZoneName: 'longGeneric' })
      .formatToParts(at ?? start)
      .find((p) => p.type === 'timeZoneName')?.value ?? zone;
  const when =
    at && new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' }).format(at);
  return (
    <Sheet
      title={t('publish.admin.schedule.title')}
      sub={<span style={bodyText}>{t('publish.admin.schedule.sub')}</span>}
      onClose={props.onClose}
      footer={
        <>
          <Button variant="secondary" onClick={props.onClose}>
            {t('publish.admin.schedule.cancel')}
          </Button>
          <Button
            icon="clock"
            disabled={!at || at.getTime() <= Date.now()}
            loading={props.busy}
            onClick={() => at && props.onSchedule(at)}
          >
            {t('publish.admin.schedule.go')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <div style={{ flex: '1 1 10rem' }}>
          <TextField
            label={t('publish.admin.schedule.day')}
            type="date"
            value={day}
            onChange={setDay}
          />
        </div>
        <div style={{ flex: '1 1 8rem' }}>
          <TextField
            label={t('publish.admin.schedule.time')}
            value={time}
            onChange={setTime}
            inputMode="numeric"
          />
        </div>
      </div>
      <span
        style={{ ...captionText, display: 'flex', gap: 'var(--space-1)', alignItems: 'center' }}
      >
        <Icon name="globe" size="var(--icon-sm)" />
        <span>
          <WithData text={t('publish.admin.schedule.zone', { zone: MARK })} values={[zoneName]} />
        </span>
      </span>
      {when && (
        <p style={{ ...bodyText, margin: 0, color: 'var(--text-strong)' }}>
          {t('publish.admin.schedule.summary', { when })}
        </p>
      )}
    </Sheet>
  );
}

/** A writer's request: an optional note to the editors, then Send. */
export function AskEditorSheet(props: {
  onSend: (note: string) => void;
  onClose: () => void;
  busy?: boolean;
}) {
  const t = useT();
  const [note, setNote] = useState('');
  return (
    <Sheet
      title={t('publish.admin.ask.title')}
      sub={<span style={bodyText}>{t('publish.admin.ask.sub')}</span>}
      onClose={props.onClose}
      footer={
        <>
          <Button variant="secondary" onClick={props.onClose}>
            {t('publish.admin.schedule.cancel')}
          </Button>
          <Button icon="send" loading={props.busy} onClick={() => props.onSend(note.trim())}>
            {t('publish.admin.ask.send')}
          </Button>
        </>
      }
    >
      <TextArea
        label={t('publish.admin.ask.note')}
        help={t('publish.admin.ask.noteHelp')}
        value={note}
        onChange={setNote}
      />
    </Sheet>
  );
}
