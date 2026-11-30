// An item's page, read from the API: the content of the version it shows, the sets its versions
// are in, the item in its other languages, "Add a language" (asked before it is sent) and, with
// the `generation` feature, where the shown version came from.
import {
  addContentVariant,
  type ContentItemDetail,
  getContentVersion,
  listContentDrafts,
  listContentItems,
  listContentSets,
} from '@buffcore/contracts/content';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { type ReactNode, useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import type { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { useNames } from '../inbox/useNames.ts';
import { useOpen } from '../people/navigate.ts';
import { AddLanguageSheet } from './AddLanguageSheet.tsx';
import { ContentItemView, shownVersion } from './ContentItemView.tsx';
import { useContentConfirms } from './confirms.ts';
import type { Kinds } from './labels.tsx';
import { RUNS_PATH } from './navigate.ts';
import { ProvenanceScreen } from './ProvenanceScreen.tsx';
import type { SetLink } from './types.ts';

export interface ItemPageProps {
  item: ContentItemDetail;
  kinds: Kinds;
  confirm: ReturnType<typeof useConfirm>;
  notice: ReactNode;
  onEdit: () => void;
  /** Compare versions: from this one, or from the one the page picks. */
  onCompare: (start?: string) => void;
  onOpenItem: (itemId: string) => void;
  onBack: () => void;
}

/** The sets an item's versions are in (one read), by set ID. Empty while loading. */
function useItemSets(itemId: string): Record<string, SetLink> {
  const { api } = useAdmin();
  const sets = useRoute(api, listContentSets, { query: { itemId, limit: 100 } });
  return Object.fromEntries(
    (sets.data?.items ?? []).map(({ id, displayId, title, state }) => [
      id,
      { id, displayId, title, state },
    ]),
  );
}

export function ItemPage(props: ItemPageProps) {
  const { item, kinds, confirm } = props;
  const { api, product } = useAdmin();
  const names = useNames();
  const sets = useItemSets(item.id);
  const shown = shownVersion(item);
  const content = useRoute(
    api,
    getContentVersion,
    { params: { itemId: item.id, versionId: shown?.id ?? '' } },
    { enabled: Boolean(shown) },
  );
  // The same kind and key in every language, this item included.
  const languages = useRoute(api, listContentItems, {
    query: { kind: item.kind, key: item.key, limit: 100 },
  });
  const known = languages.data?.items ?? [];
  const newLanguages = languages.data
    ? product.locales.filter((l) => l !== item.locale && !known.some((i) => i.locale === l))
    : [];
  const words = useContentConfirms(kinds);
  const addVariant = useAction(api, addContentVariant, [
    listContentItems.path,
    listContentDrafts.path,
  ]);
  const [adding, setAdding] = useState(false);
  const [tracing, setTracing] = useState(false);
  const open = useOpen();
  const traced = product.features.includes('generation') && shown;

  return (
    <ContentItemView
      item={item}
      kinds={kinds}
      content={content.data?.content}
      contentState={
        content.error ? (
          <ErrorState error={content.error} onRetry={() => void content.refetch()} />
        ) : content.isPending ? (
          <Loading />
        ) : undefined
      }
      sets={sets}
      languages={known}
      newLanguages={newLanguages}
      names={names}
      onBack={props.onBack}
      onEdit={props.onEdit}
      onCompare={() => props.onCompare()}
      onVersion={(versionId) => props.onCompare(versionId === shown?.id ? undefined : versionId)}
      onOpenItem={props.onOpenItem}
      onAddLanguage={() => setAdding(true)}
      onProvenance={traced ? () => setTracing(true) : undefined}
      notice={props.notice}
      overlay={
        <>
          {adding && (
            <AddLanguageSheet
              item={item}
              languages={newLanguages}
              onCancel={() => setAdding(false)}
              onSubmit={(locale) => {
                setAdding(false);
                confirm.ask({
                  ...words.addLanguage(item, locale),
                  run: () =>
                    addVariant.mutateAsync({ params: { itemId: item.id }, body: { locale } }),
                });
              }}
            />
          )}
          {tracing && traced && (
            <ProvenanceScreen
              versionId={traced.id}
              onOpenRun={(run) => open(RUNS_PATH, { run })}
              onClose={() => setTracing(false)}
            />
          )}
          {confirm.dialog}
        </>
      }
    />
  );
}
