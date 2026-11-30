// Words and small pieces the Content views share: a kind's name, an item's name, a version's
// state, and a version's content shown the kind's way.
import type {
  ContentItem,
  ContentVersionRow,
  ContentVersionState,
} from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ContentKindRenderProps, ContentKindView } from '../../admin-context.ts';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import type { DataCell } from '../../components/DataList.tsx';
import { JsonView } from '../../components/JsonView.tsx';
import type { Tone } from '../../components/tone.ts';

/** How the product shows each content kind (`useAdmin().contentKinds`). */
export type Kinds = Readonly<Record<string, ContentKindView>>;

/** A kind's name from the product's label, or the kind as it is. */
export function useKindName(kinds: Kinds) {
  const t = useT();
  return (kind: string) => {
    const view = kinds[kind];
    return view ? t(view.label) : kind;
  };
}

/** An item as people read it: "Tip · welcome". */
export function useItemName(kinds: Kinds) {
  const kindName = useKindName(kinds);
  return (item: Pick<ContentItem, 'kind' | 'key'>) => `${kindName(item.kind)} · ${item.key}`;
}

const STATE_TONE: Record<ContentVersionState, Tone> = {
  draft: 'neutral',
  published: 'success',
  previous: 'neutral',
};

/** A version's state: Draft, Live (the published one) or Previous. */
export function VersionStateBadge({ state }: { state: ContentVersionState }) {
  const t = useT();
  return (
    <Badge tone={STATE_TONE[state]} {...(state === 'draft' ? { icon: 'pencil' as const } : {})}>
      {t(`admin.content.version.state.${state}`)}
    </Badge>
  );
}

/** A language variant whose source has published something newer since it was made. */
export function OutdatedBadge() {
  const t = useT();
  return (
    <Badge tone="attention" icon="refresh-cw">
      {t('admin.content.outdated')}
    </Badge>
  );
}

/** An item row's Live and Draft cells, for the lists of items. */
export function useItemCells() {
  const t = useT();
  const live = t('admin.content.version.state.published');
  const draft = t('admin.content.version.state.draft');
  return {
    live: (item: Pick<ContentItem, 'liveVersionId'>): DataCell =>
      item.liveVersionId
        ? { v: live, el: <Badge tone="success">{live}</Badge> }
        : { v: t('admin.content.items.nothingLive') },
    draft: (item: Pick<ContentItem, 'draftVersionId'>): DataCell | null =>
      item.draftVersionId ? { v: draft, el: <Badge icon="pencil">{draft}</Badge> } : null,
  };
}

/** What a kind's `Render` gets besides the content: which item and which version it shows. */
export function shownAs(
  item: Pick<ContentItem, 'key' | 'locale'>,
  version: Pick<ContentVersionRow, 'id' | 'versionNo' | 'state' | 'setId'> | undefined,
): Omit<ContentKindRenderProps, 'content'> {
  const { key, locale } = item;
  if (!version) return { item: { key, locale } };
  const { id, versionNo, state, setId } = version;
  return { item: { key, locale }, version: { id, versionNo, state, setId } };
}

/** One version's content: the product's renderer for the kind, or its JSON. */
export function ContentBlock({
  kind,
  label,
  ...shown
}: ContentKindRenderProps & {
  kind: ContentKindView | undefined;
  /** Names the JSON block for screen readers. */
  label: string;
}) {
  const Render = kind?.Render;
  return Render ? <Render {...shown} /> : <JsonView value={shown.content} label={label} />;
}

/** The way back from a detail to its list, keeping the list's filters. */
export function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <Button variant="ghost" icon="arrow-left" onClick={onBack}>
      {label}
    </Button>
  );
}
