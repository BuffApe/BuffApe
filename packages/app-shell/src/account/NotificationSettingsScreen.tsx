import {
  getNotificationSettings,
  type NotificationChannel,
  type NotificationSettings,
  updateNotificationSettings,
} from '@buffcore/contracts/notifications';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useEffect, useState } from 'react';
import { useShell } from '../context.ts';
import type { PushControls } from '../push/index.ts';
import { Loading, Offline } from '../states.tsx';
import { NotificationSettingsView, type QuietHoursValue } from './NotificationSettingsView.tsx';

export interface NotificationSettingsScreenProps {
  onBack: () => void;
  /**
   * With `push` on: `usePush()` from `@buffcore/app-shell/push`, for the "Notifications on this
   * device" row. Without it the row isn't shown (and nothing of push is bundled).
   */
  push?: PushControls;
}

interface Draft {
  off: Record<string, NotificationChannel[]>;
  quiet: QuietHoursValue;
}

/** The time zone this device is in, for quiet hours not set yet. */
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The settings as the person edits them: quiet hours off start at 21:00 to 07:00 here. */
function draftOf(settings: NotificationSettings): Draft {
  const q = settings.quietHours;
  return {
    off: Object.fromEntries(settings.kinds.map((k) => [k.key, [...k.off]])),
    quiet: q
      ? { on: true, ...q }
      : { on: false, from: '21:00', to: '07:00', timeZone: deviceZone() },
  };
}

/** What `PUT /v1/notifications/settings` takes: kinds with every channel on are left out. */
const bodyOf = ({ off, quiet }: Draft) => ({
  off: Object.fromEntries(Object.entries(off).filter(([, channels]) => channels.length > 0)),
  quietHours: quiet.on ? { from: quiet.from, to: quiet.to, timeZone: quiet.timeZone } : null,
});

/** Notification settings, wired: channels per kind and quiet hours, saved together. */
export function NotificationSettingsScreen({ onBack, push }: NotificationSettingsScreenProps) {
  const { api } = useShell();
  const [turning, setTurning] = useState(false);
  const settings = useRoute(api, getNotificationSettings, {});
  const save = useAction(api, updateNotificationSettings, [getNotificationSettings.path]);
  const [draft, setDraft] = useState<Draft>();
  const loaded = settings.data;
  useEffect(() => {
    if (loaded) setDraft((now) => now ?? draftOf(loaded));
  }, [loaded]);

  if (settings.error) return <Offline onRetry={() => void settings.refetch()} />;
  if (!loaded || !draft) return <Loading />;

  const changed = JSON.stringify(bodyOf(draft)) !== JSON.stringify(bodyOf(draftOf(loaded)));
  const edit = (next: Draft) => {
    save.reset();
    setDraft(next);
  };
  return (
    <NotificationSettingsView
      kinds={loaded.kinds.map((k) => ({ ...k, off: draft.off[k.key] ?? [] }))}
      {...(push
        ? {
            push: {
              state: push.state,
              busy: turning,
              onTurnOn: () => {
                setTurning(true);
                void push.turnOn().finally(() => setTurning(false));
              },
            },
          }
        : {})}
      onChannel={(kind, channel, on) => {
        const now = (draft.off[kind] ?? []).filter((c) => c !== channel);
        edit({ ...draft, off: { ...draft.off, [kind]: on ? now : [...now, channel] } });
      }}
      quiet={draft.quiet}
      onQuiet={(quiet) => edit({ ...draft, quiet })}
      onSave={() =>
        save.mutate({ body: bodyOf(draft) }, { onSuccess: (saved) => setDraft(draftOf(saved)) })
      }
      changed={changed}
      busy={save.isPending}
      saved={save.isSuccess}
      failed={save.isError}
      onBack={onBack}
    />
  );
}
