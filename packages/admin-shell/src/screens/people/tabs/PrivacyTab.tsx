// People › Account › Privacy, wired: export the account's data, delete it, cancel a held
// deletion (each asks first and is an audited write), and download a ready export (an audited
// read: the browser fetches the ZIP with the operator's session). The product's days come from
// the server, so the words always name them right.
import {
  ADMIN_EXPORT_DOWNLOAD_PATH,
  adminAskDeletion,
  adminAskExport,
  adminCancelPrivacyRequest,
  adminListPrivacyRequests,
  getPrivacySettings,
} from '@buffcore/contracts/privacy';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../../admin-context.ts';
import { useConfirm } from '../../../components/ConfirmDialog.tsx';
import { useDescribeError } from '../../../components/states.tsx';
import { usePagedRoute } from '../../../hooks.ts';
import { usePeopleConfirms } from './confirms.ts';
import { useAccountNames } from './names.ts';
import { PrivacyView } from './PrivacyView.tsx';
import { toPrivacyRows } from './privacy-rows.ts';
import { LoadMore, waiting } from './reads.tsx';

/** Download through the browser: its own progress, no ZIP held in the page's memory. */
export function downloadExport(baseUrl: string, requestId: string): void {
  const link = document.createElement('a');
  link.href = baseUrl + ADMIN_EXPORT_DOWNLOAD_PATH.replace(':requestId', requestId);
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
}

function useWrites() {
  const { api } = useAdmin();
  const again = [adminListPrivacyRequests.path];
  return {
    ask: useAction(api, adminAskExport, again),
    delete: useAction(api, adminAskDeletion, again),
    cancel: useAction(api, adminCancelPrivacyRequest, again),
  };
}

export function PrivacyTab({ id }: { id: string }) {
  const t = useT();
  const { api } = useAdmin();
  const names = useAccountNames(id, { operators: true });
  const settings = useRoute(api, getPrivacySettings, {}, { staleTime: Infinity });
  const list = usePagedRoute(api, adminListPrivacyRequests, { limit: 25 }, { accountId: id });
  const writes = useWrites();
  const confirm = useConfirm(useDescribeError());
  const words = usePeopleConfirms();
  const params = { params: { accountId: id } };
  const days = settings.data ?? { exportDays: 0, holdDays: 0 };
  return (
    <>
      <PrivacyView
        requests={toPrivacyRows(list.items, names, t('admin.privacy.bySystem'))}
        exportDays={days.exportDays}
        holdDays={days.holdDays}
        onExport={() =>
          confirm.ask({
            ...words.export(days.exportDays),
            run: () => writes.ask.mutateAsync(params),
          })
        }
        onDelete={() =>
          confirm.ask({
            ...words.delete(days.holdDays),
            run: () => writes.delete.mutateAsync({ ...params, body: {} }),
          })
        }
        onCancel={(row) =>
          confirm.ask({
            ...words.cancel(row),
            run: () => writes.cancel.mutateAsync({ params: { requestId: row.id } }),
          })
        }
        onDownload={(row) => downloadExport(api.baseUrl, row.id)}
        notice={confirm.notice}
        overlay={confirm.dialog}
        {...waiting([list, settings, ...names.reads])}
      />
      <LoadMore list={list} />
    </>
  );
}
