// History's screen: the versions, the one chosen read at this release's block versions, and
// restore. The view names the draft a restore replaces, and its schedule (P1's banner), so pressing
// restore confirms it. The restore names the draft's revision as History first read it: when
// someone saved since, the server refuses it (`draft_stale`) and the screen asks for a Reload,
// never sending it again by itself.
import { ErrorState, Loading, useAdmin } from '@buffcore/admin-shell';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import * as recordRoutes from '../../access/contract.ts';
import { codeOf } from '../editor/refusals.ts';
import * as h from './contract.ts';
import { HistoryView } from './HistoryView.tsx';

interface RecordSeen {
  revision: string | null;
  publishAt: string | null;
}

export interface HistoryScreenProps {
  itemId: string;
  label: (type: string) => string;
  onBack: () => void;
}

/** A person's name as the console has it: the signed-in one by name, others by a short ID. */
export function useWho() {
  const { me } = useAdmin();
  return (id: string) => (id === me.user.id ? (me.user.name ?? id) : id.slice(-8));
}

export function HistoryScreen({ itemId, label, onBack }: HistoryScreenProps) {
  const { api } = useAdmin();
  const who = useWho();
  const record = useRoute(api, recordRoutes.getRecord, { params: { itemId } });
  const versions = useRoute(api, h.listVersions, { params: { itemId } });
  const [chosen, setChosen] = useState<string>();
  const items = versions.data?.items ?? [];
  const selected = chosen ?? items.find((v) => v.state !== 'draft')?.versionId ?? null;
  const version = useRoute(
    api,
    h.getVersion,
    { params: { itemId, versionId: selected ?? '' } },
    { enabled: Boolean(selected) },
  );
  const restore = useAction(api, h.restoreVersion);
  // The draft as this screen showed it: its revision is what a restore replaces.
  const [seen, setSeen] = useState<RecordSeen>();
  const shown =
    seen ?? (record.data && { revision: record.data.revision, publishAt: record.data.publishAt });
  if (!seen && shown) setSeen(shown);
  const stale = codeOf(restore.error) === 'draft_stale';
  const run = async () => {
    if (!selected || !shown) return;
    await restore.mutateAsync({
      params: { itemId },
      body: { versionId: selected, revision: shown.revision, replaceDraft: true },
    });
    onBack();
  };
  const reload = async () => {
    const [fresh] = await Promise.all([record.refetch(), versions.refetch()]);
    restore.reset();
    setSeen(fresh.data && { revision: fresh.data.revision, publishAt: fresh.data.publishAt });
  };
  const error = versions.error ?? record.error ?? (stale ? null : restore.error);
  return (
    <HistoryView
      title={record.data?.title ?? ''}
      versions={items}
      selected={selected}
      body={version.data?.content.body ?? null}
      onSelect={setChosen}
      onRestore={() => void run().catch(() => {})}
      onBack={onBack}
      restoring={restore.isPending}
      label={label}
      who={who}
      publishAt={shown?.publishAt ?? null}
      stale={stale}
      onReload={() => void reload()}
      state={
        versions.isPending ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} onRetry={() => void versions.refetch()} />
        ) : undefined
      }
    />
  );
}
