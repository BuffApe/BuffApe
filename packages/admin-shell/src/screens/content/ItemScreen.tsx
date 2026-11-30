// One content item, read from the API, and the page its place in the address picks: the item,
// its draft's editor, or two versions compared. The writes made here say what they did on the item.
import { getContentItem } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { Banner } from '../../components/Banner.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { ComparePage } from './ComparePage.tsx';
import { EditPage } from './EditPage.tsx';
import { ItemPage } from './ItemPage.tsx';
import { BackButton } from './labels.tsx';
import { useKinds } from './navigate.ts';

/** What the item's page shows: the item, its draft's editor, or two versions (by ID). */
export interface ItemPlace {
  view?: 'edit' | 'compare';
  start?: string;
  end?: string;
}

export interface ItemScreenProps {
  itemId: string;
  place: ItemPlace;
  onPlace: (place: ItemPlace) => void;
  onOpenItem: (itemId: string) => void;
  onBack: () => void;
}

export function ItemScreen({ itemId, place, onPlace, onOpenItem, onBack }: ItemScreenProps) {
  const t = useT();
  const { api } = useAdmin();
  const kinds = useKinds();
  const item = useRoute(api, getContentItem, { params: { itemId } });
  const confirm = useConfirm(useDescribeError());
  const [saved, setSaved] = useState(false);
  const toItem = () => onPlace({});

  if (!item.data)
    return (
      <Page
        audit={false}
        actions={<BackButton label={t('admin.content.items.back')} onBack={onBack} />}
      >
        {item.error ? (
          <ErrorState error={item.error} onRetry={() => void item.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  if (place.view === 'edit')
    return (
      <EditPage
        item={item.data}
        kinds={kinds}
        confirm={confirm}
        onSaved={() => {
          setSaved(true);
          toItem();
        }}
        onCancel={toItem}
      />
    );
  if (place.view === 'compare')
    return (
      <ComparePage
        item={item.data}
        kinds={kinds}
        start={place.start}
        end={place.end}
        onPick={(start, end) => onPlace({ view: 'compare', start, end })}
        onBack={toItem}
      />
    );
  return (
    <ItemPage
      item={item.data}
      kinds={kinds}
      confirm={confirm}
      notice={
        <>
          {saved && (
            <Banner tone="success" onDismiss={() => setSaved(false)}>
              {t('admin.content.save.done')}
            </Banner>
          )}
          {confirm.notice}
        </>
      }
      onEdit={() => onPlace({ view: 'edit' })}
      onCompare={(start) => onPlace({ view: 'compare', ...(start ? { start } : {}) })}
      onOpenItem={onOpenItem}
      onBack={onBack}
    />
  );
}
