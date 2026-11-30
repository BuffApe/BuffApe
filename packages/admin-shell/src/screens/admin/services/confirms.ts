// What turning a service on or off asks first: what goes through it (or stops), what happens to
// its channel when it was the only one on, that every server follows within seconds, and the
// undo. The dialog adds that it's recorded. The container adds the write (`run`); scenes show the
// same words.
import { useT } from '@buffcore/i18n/react';
import type { ConfirmWords } from '../../content/confirms.ts';
import type { ServiceRow } from './types.ts';

type Service = Pick<ServiceRow, 'label' | 'channel' | 'lastTest'>;

/** What turning a service on starts, by channel. */
const ON = {
  email: 'onEmail',
  push: 'onPush',
  'sign-in': 'onSignIn',
  inbound: 'onInbound',
} as const;

export interface OffContext {
  /** No other service of its channel is on. */
  alone: boolean;
  production: boolean;
}

export function useServiceConfirms() {
  const t = useT();
  return {
    on: ({ label, channel, lastTest }: Service): ConfirmWords => {
      const service = t(label);
      return {
        title: t('admin.services.confirm.onTitle', { service }),
        changes: [
          t(`admin.services.confirm.${ON[channel]}`, { service }),
          ...(lastTest?.ok ? [] : [t('admin.services.confirm.notPassed')]),
          t('admin.services.confirm.reach'),
        ],
        undo: t('admin.services.confirm.onUndo'),
        ok: t('admin.services.turnOn'),
        done: t('admin.services.confirm.onDone', { service }),
      };
    },
    off: ({ label, channel }: Service, { alone, production }: OffContext): ConfirmWords => {
      const service = t(label);
      const where = production ? 'aloneProduction' : 'aloneDevelopment';
      return {
        title: t('admin.services.confirm.offTitle', { service }),
        changes: [
          t('admin.services.confirm.offStops', { service }),
          ...(alone ? [t(`admin.services.confirm.${where}.${channel}`)] : []),
          t('admin.services.confirm.reach'),
        ],
        undo: t('admin.services.confirm.offUndo'),
        ok: t('admin.services.turnOff'),
        danger: true,
        done: t('admin.services.confirm.offDone', { service }),
      };
    },
  };
}
