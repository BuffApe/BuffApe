// What making and revoking keys and clients ask first: exactly what changes and how to undo it.
// The screens add the writes; the prototype's scenes show the same words.
import { useT } from '@buffcore/i18n/react';
import { useFormat, useRoleLabel } from '../../../hooks.ts';
import type { ConfirmWords } from '../../content/confirms.ts';
import type { ClientDraft, KeyDraft } from './KeySheets.tsx';
import type { ApiKey, McpClient } from './types.ts';

export function useKeyConfirms() {
  const t = useT();
  const f = useFormat();
  const role = useRoleLabel();
  return {
    create: (kind: 'api' | 'gateway', draft: KeyDraft): ConfirmWords => ({
      title: t(`admin.connect.confirm.create.${kind}`, { name: draft.name.trim() }),
      changes: [
        kind === 'api'
          ? t('admin.connect.confirm.roles', { roles: f.list(draft.roles.map(role)) })
          : t('admin.connect.confirm.gatewayOnly'),
        t('admin.connect.confirm.lasts', { count: Number(draft.days) }),
        t('admin.connect.confirm.shownOnce'),
      ],
      undo: t('admin.connect.confirm.createUndo'),
      ok: t('admin.connect.confirm.createOk'),
      done: t('admin.connect.confirm.createDone', { name: draft.name.trim() }),
    }),

    register: (draft: ClientDraft): ConfirmWords => ({
      title: t('admin.connect.confirm.register', { name: draft.name.trim() }),
      changes: [
        t('admin.connect.confirm.registerSignIn'),
        t('admin.connect.confirm.registerReturns', {
          count: draft.redirects.split('\n').filter((x) => x.trim()).length,
        }),
        t('admin.connect.confirm.shownOnceClient'),
      ],
      undo: t('admin.connect.confirm.registerUndo'),
      ok: t('admin.connect.confirm.registerOk'),
      done: t('admin.connect.confirm.registerDone', { name: draft.name.trim() }),
    }),

    revokeKey: (key: ApiKey): ConfirmWords => ({
      title: t('admin.connect.confirm.revoke', { name: key.name }),
      changes: [
        t('admin.connect.confirm.revokeNext'),
        t(`admin.connect.confirm.revokeStops.${key.kind}`),
      ],
      undo: t('admin.connect.confirm.revokeUndo'),
      ok: t('admin.connect.revoke'),
      danger: true,
      done: t('admin.connect.confirm.revokeDone', { name: key.name }),
    }),

    revokeClient: (client: McpClient): ConfirmWords => ({
      title: t('admin.connect.confirm.revoke', { name: client.name }),
      changes: [
        t('admin.connect.confirm.revokeClientSignIn', { name: client.name }),
        t('admin.connect.confirm.revokeClientGrants', { count: client.grants }),
      ],
      undo: t('admin.connect.confirm.revokeClientUndo'),
      ok: t('admin.connect.revoke'),
      danger: true,
      done: t('admin.connect.confirm.revokeDone', { name: client.name }),
    }),
  };
}
