// Edit an item's draft, read from the API: the content it starts from (the draft, else what is
// live), then the JSON editor, or the product's own editor when its kind has one (`Edit`). A save
// asks first; the server checks the content against the kind's schema and, when it doesn't fit,
// the page says what to fix.
import {
  type ContentItemDetail,
  getContentItem,
  getContentVersion,
  listContentDrafts,
  listContentItems,
  saveContentDraft,
} from '@buffcore/contracts/content';
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import type { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { ContentEditView } from './ContentEditView.tsx';
import { shownVersion } from './ContentItemView.tsx';
import { useContentConfirms } from './confirms.ts';
import { BackButton, type Kinds } from './labels.tsx';
import type { SaveProblem } from './types.ts';

type Content = Record<string, unknown>;

export interface EditPageProps {
  item: ContentItemDetail;
  kinds: Kinds;
  confirm: ReturnType<typeof useConfirm>;
  onSaved: () => void;
  onCancel: () => void;
}

/** A save the server refused because the content doesn't fit its kind: its sentence and fields. */
function refusal(error: unknown, t: T): SaveProblem | undefined {
  if (!(error instanceof ApiCallError) || error.code !== 'validation_failed') return undefined;
  const issues = error.details?.issues;
  return {
    message: error.text(t),
    ...(Array.isArray(issues) ? { issues: issues as SaveProblem['issues'] } : {}),
  };
}

export function EditPage(props: EditPageProps) {
  const t = useT();
  const { api } = useAdmin();
  const from = shownVersion(props.item);
  const version = useRoute(
    api,
    getContentVersion,
    { params: { itemId: props.item.id, versionId: from?.id ?? '' } },
    { enabled: Boolean(from) },
  );
  if (!from || !version.data)
    return (
      <Page
        audit={false}
        title={t('admin.content.edit.title')}
        actions={<BackButton label={t('admin.content.compare.back')} onBack={props.onCancel} />}
      >
        {version.error ? (
          <ErrorState error={version.error} onRetry={() => void version.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  return <Editor {...props} from={from} content={version.data.content} />;
}

function Editor({
  item,
  kinds,
  confirm,
  onSaved,
  onCancel,
  from,
  content,
}: EditPageProps & { from: NonNullable<ReturnType<typeof shownVersion>>; content: Content }) {
  const t = useT();
  const { api } = useAdmin();
  const words = useContentConfirms(kinds);
  const save = useAction(api, saveContentDraft, [
    getContentItem.path,
    getContentVersion.path,
    listContentItems.path,
    listContentDrafts.path,
  ]);
  const [text, setText] = useState(() => JSON.stringify(content, null, 2));
  const [problem, setProblem] = useState<SaveProblem>();
  const draft = item.versions.find((v) => v.id === item.draftVersionId);

  const onSave = (value: Content) => {
    setProblem(undefined);
    // The page says the draft is saved (`onSaved`); a refusal is shown here, not as a notice.
    const { done: _done, ...ask } = words.saveDraft(item, draft, item.versions.length + 1);
    confirm.ask({
      ...ask,
      run: async () => {
        try {
          await save.mutateAsync({ params: { itemId: item.id }, body: { content: value } });
        } catch (error) {
          const refused = refusal(error, t);
          if (!refused) throw error;
          setProblem(refused);
          return;
        }
        onSaved();
      },
    });
  };

  const Edit = kinds[item.kind]?.Edit;
  if (Edit)
    return (
      <>
        <Edit item={item} content={content} onSave={onSave} problem={problem} onCancel={onCancel} />
        {confirm.dialog}
      </>
    );
  return (
    <ContentEditView
      item={item}
      kinds={kinds}
      from={from}
      text={text}
      onText={setText}
      problem={problem}
      saving={save.isPending}
      onSave={() => {
        let value: unknown;
        try {
          value = JSON.parse(text);
        } catch {
          setProblem({ message: t('admin.content.edit.notJson') });
          return;
        }
        // Anything but an object is the server's to refuse, with the rest of its checks.
        onSave(value as Content);
      }}
      onCancel={onCancel}
      overlay={confirm.dialog}
    />
  );
}
