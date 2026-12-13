import type { ReportDraft, ReportStudioDraftBody } from '@buffcore/contracts/workbench';
import type { HeartLinkValue } from './heart-api.ts';
import { discardReport, draftReport } from './report-api.ts';

/**
 * The drafts of one open report sheet (C9). One draft is in flight at a time, each replacing the
 * last (the server deletes it), so a quick tick and untick or two removals never leave an older
 * draft behind. Closing deletes every draft of the sheet, and any that arrives after closing is
 * deleted on arrival. A sent draft is the server's to keep or delete.
 */
export function sheetDrafts(link: HeartLinkValue) {
  const ids = new Set<string>();
  let latest: string | undefined;
  let open = true;
  let queue: Promise<unknown> = Promise.resolve();
  const discard = (id: string) => void discardReport(link, id);

  const close = () => {
    open = false;
    for (const id of ids) discard(id);
    ids.clear();
  };

  return {
    /** Drafts in turn; undefined when it failed or the sheet closed meanwhile. */
    draft(make: (replaces?: string) => ReportStudioDraftBody): Promise<ReportDraft | undefined> {
      const next = queue.then(async () => {
        if (!open) return undefined;
        const draft = await draftReport(link, make(latest)).catch(() => undefined);
        if (!draft) return undefined;
        if (!open) {
          discard(draft.id);
          return undefined;
        }
        // The one it replaced is gone on the server; any other id is stale and goes too.
        for (const id of ids) if (id !== draft.id && id !== latest) discard(id);
        ids.clear();
        ids.add(draft.id);
        latest = draft.id;
        return draft;
      });
      queue = next.catch(() => undefined);
      return next;
    },
    /** Sent (or kept to send again): no longer the sheet's to delete. */
    sent(id: string) {
      ids.delete(id);
      close();
    },
    close,
  };
}

export type SheetDrafts = ReturnType<typeof sheetDrafts>;
