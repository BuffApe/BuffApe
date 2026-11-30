// What an account's v0.5 tabs ask first: removing a device, exporting the account's data,
// deleting the account and cancelling its deletion. The dialog adds that it's recorded. The
// container (S16) adds the write (`run`); scenes show the same words.
import { useT } from '@buffcore/i18n/react';
import { useFormat } from '../../../hooks.ts';
import type { ConfirmWords } from '../../content/confirms.ts';
import type { DeviceRow, PrivacyRequestRow } from './types.ts';

export function usePeopleConfirms() {
  const t = useT();
  const f = useFormat();
  return {
    remove: ({ name, profiles }: Pick<DeviceRow, 'name' | 'profiles'>): ConfirmWords => ({
      title: t('admin.devices.confirm.title', { name }),
      changes: [
        t('admin.devices.confirm.stops', { name }),
        t('admin.devices.confirm.profiles', { profiles: f.list(profiles) }),
        t('admin.devices.confirm.live'),
      ],
      undo: t('admin.devices.confirm.undo'),
      ok: t('admin.devices.remove'),
      danger: true,
      done: t('admin.devices.confirm.done', { name }),
    }),
    export: (days: number): ConfirmWords => ({
      title: t('admin.privacy.confirm.exportTitle'),
      changes: [
        t('admin.privacy.confirm.exportMakes'),
        t('admin.privacy.confirm.exportKept', { days }),
      ],
      undo: t('admin.privacy.confirm.exportUndo'),
      ok: t('admin.privacy.export.ask'),
      done: t('admin.privacy.confirm.exportDone'),
    }),
    delete: (days: number): ConfirmWords => ({
      title: t('admin.privacy.confirm.deleteTitle'),
      changes: [
        t('admin.privacy.confirm.deleteStops'),
        t('admin.privacy.confirm.deleteAfter', { days }),
        t('admin.privacy.confirm.deleteEmail'),
      ],
      undo: t('admin.privacy.confirm.deleteUndo', { days }),
      ok: t('admin.privacy.delete.ask'),
      danger: true,
      done: t('admin.privacy.confirm.deleteDone'),
    }),
    cancel: ({ about, profile }: Pick<PrivacyRequestRow, 'about' | 'profile'>): ConfirmWords => ({
      title:
        about === 'profile' && profile
          ? t('admin.privacy.confirm.cancelProfileTitle', { name: profile })
          : t('admin.privacy.confirm.cancelTitle'),
      changes: [t('admin.privacy.confirm.cancelKeeps'), t('admin.privacy.confirm.cancelUse')],
      undo: t('admin.privacy.confirm.cancelUndo'),
      ok: t('admin.privacy.cancel'),
      done: t('admin.privacy.confirm.cancelDone'),
    }),
  };
}
