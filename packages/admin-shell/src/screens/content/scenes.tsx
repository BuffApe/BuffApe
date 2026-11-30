// The Content views for prototype scenes (Runs, provenance and Translations too): each view, plus
// the views with a sheet or a question open (the containers put the same sheets and confirms in
// `overlay`). Development only: exported through `@buffcore/admin-shell/prototype`, which
// products load behind `import.meta.env.DEV`.
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { AddDraftsSheet, type AddDraftsSheetProps } from './AddDraftsSheet.tsx';
import { AddLanguageSheet, type AddLanguageSheetProps } from './AddLanguageSheet.tsx';
import { ContentItemView, type ContentItemViewProps } from './ContentItemView.tsx';
import { ContentSetsView, type ContentSetsViewProps } from './ContentSetsView.tsx';
import { ContentSetView, type ContentSetViewProps } from './ContentSetView.tsx';
import { useContentConfirms } from './confirms.ts';
import { NewSetSheet, type NewSetSheetProps } from './NewSetSheet.tsx';
import { ProvenanceSheet, type ProvenanceSheetProps } from './ProvenanceSheet.tsx';
import { RunStartSheet, type RunStartSheetProps } from './RunStartSheet.tsx';
import { RunsView, type RunsViewProps } from './RunsView.tsx';
import { RunView, type RunViewProps } from './RunView.tsx';
import { useRunConfirms } from './runConfirms.ts';

export { ContentCompareView } from './ContentCompareView.tsx';
export { ContentEditView } from './ContentEditView.tsx';
export { ContentItemsView } from './ContentItemsView.tsx';
export {
  LanguageGapsView,
  type LanguageGapsViewProps,
  TranslationsView,
  type TranslationsViewProps,
} from './TranslationsView.tsx';
export type * from './translations-types.ts';
export { ContentItemView, ContentSetsView, ContentSetView, RunsView, RunView };

/** In a scene, the dialogs' buttons do nothing. */
const noop = () => {};

/** An item with "Add a language" open. */
export function ContentItemAddingLanguage({
  sheet,
  ...page
}: ContentItemViewProps & { sheet: AddLanguageSheetProps }) {
  return <ContentItemView {...page} overlay={<AddLanguageSheet {...sheet} />} />;
}

/** The sets with "New set" open. */
export function ContentSetsAddingSet({
  sheet,
  ...page
}: ContentSetsViewProps & { sheet: NewSetSheetProps }) {
  return <ContentSetsView {...page} overlay={<NewSetSheet {...sheet} />} />;
}

/** A set with "Add drafts" open. */
export function ContentSetAddingDrafts({
  sheet,
  ...page
}: ContentSetViewProps & { sheet: AddDraftsSheetProps }) {
  return <ContentSetView {...page} overlay={<AddDraftsSheet {...sheet} />} />;
}

/** A set asking before it is submitted for review or rolled back. */
export function ContentSetAsking({
  ask,
  ...page
}: ContentSetViewProps & { ask: 'submit' | 'rollBack' }) {
  const words = useContentConfirms(page.kinds)[ask](page.set);
  return (
    <ContentSetView
      {...page}
      overlay={
        <ConfirmDialog
          title={words.title}
          changes={words.changes}
          ok={words.ok}
          {...(words.undo ? { undo: words.undo } : {})}
          {...(words.danger ? { danger: true } : {})}
          onOk={noop}
          onCancel={noop}
        />
      }
    />
  );
}

/** Content › Runs with "Start a run" open. */
export function RunsStarting({ sheet, ...page }: RunsViewProps & { sheet: RunStartSheetProps }) {
  return <RunsView {...page} overlay={<RunStartSheet {...sheet} />} />;
}

/** A run asking before it is cancelled. */
export function RunAskingCancel(page: RunViewProps) {
  const words = useRunConfirms().cancel(page.run);
  return (
    <RunView
      {...page}
      overlay={
        <ConfirmDialog
          title={words.title}
          changes={words.changes}
          ok={words.ok}
          {...(words.undo ? { undo: words.undo } : {})}
          danger
          onOk={noop}
          onCancel={noop}
        />
      }
    />
  );
}

/** An item with its shown version's provenance open. */
export function ContentItemProvenance({
  sheet,
  ...page
}: ContentItemViewProps & { sheet: ProvenanceSheetProps }) {
  return <ContentItemView {...page} overlay={<ProvenanceSheet {...sheet} />} />;
}
