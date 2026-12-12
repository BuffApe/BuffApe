// The block editor's screen: the view wired to the record's routes, the draft saved as it changes,
// preview in a new tab, publish and schedule for editors, a request for writers, and the media
// picker for an image block.
import { useAdmin } from '@buffcore/admin-shell';
import { CONTENT_ACTIONS, type ContentRecordDetail } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import * as c from '../../access/contract.ts';
import { useMediaLibrary } from '../media/MediaScreen.tsx';
import { MediaPicker } from '../media/sheets.tsx';
import { useNarrow } from '../parts.tsx';
import { type ActionWords, type Outcome, preview, act as runAct } from './actions.ts';
import { BodyCanvas, useBodyEditor } from './BodyEditor.tsx';
import { insertBlock, moveBlock, setBlockAt } from './commands.ts';
import { previewRecord } from './contract.ts';
import { EditorView, type Refusal } from './EditorView.tsx';
import { BlockLabels } from './FormBlockView.tsx';
import { Picker } from './Picker.tsx';
import { codeOf, refusedOf } from './refusals.ts';
import { BlockSettings } from './SettingsPanel.tsx';
import type { EditorSetup } from './setup.ts';
import { AskEditorSheet, ScheduleSheet } from './sheets.tsx';
import { soundBody } from './sound.ts';
import { editorIndex, savedIndex, useDraft } from './useDraft.ts';

export interface EditorScreenProps {
  setup: EditorSetup;
  /** The record opened, or null for a new one of `kind`. */
  record: ContentRecordDetail | null;
  kind: string;
  onCreated: (itemId: string) => void;
  /** Each saved draft, as the server returned it. */
  onSaved?: (saved: ContentRecordDetail) => void;
  /** Leave for the record's history: the pending save is sent first. */
  onHistory: () => void;
  onReload: () => void;
}

type Sheet = 'schedule' | 'ask' | 'media' | null;

export function EditorScreen(props: EditorScreenProps) {
  const { setup, record } = props;
  const t = useT();
  const { api, me, product } = useAdmin();
  const phone = useNarrow();
  const roles = me.operator?.roles ?? [];
  const canPublish = CONTENT_ACTIONS.publish_record.roles.some((r) => roles.includes(r));
  const kindDef = setup.kinds.find((k) => k.kind === (record?.kind ?? props.kind));
  const draft = useDraft(
    api,
    record,
    record
      ? null
      : {
          kind: props.kind,
          locale: product.locales[0] ?? 'en',
          path: `${kindDef?.pathPrefix ?? ''}/`,
        },
    props.onCreated,
    props.onSaved,
  );
  const [outcome, setOutcome] = useState<Outcome>({});
  const body = useBodyEditor(
    draft.content.body,
    setup.defs,
    // The guard a save relies on: never an ID or version a save would refuse.
    (b) => draft.change({ body: soundBody(b, setup.defs) }),
    () => setOutcome({ problem: t('publish.admin.edit.dropped') }),
  );
  const [sheet, setSheet] = useState<Sheet>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const words: ActionWords = {
    done: t('publish.admin.edit.done'),
    saveFailed: t('publish.admin.edit.saveFailed'),
    nothingSaved: t('publish.admin.edit.nothingSaved'),
    staleFirst: t('publish.admin.edit.staleFirst'),
  };
  const library = useMediaLibrary();
  const detail = draft.detail;
  const failed = outcome.error ?? draft.error;
  const refused = refusedOf(failed);
  const selected = body.selected;
  const block = draft.content.body[selected];

  const act = async (run: Parameters<typeof runAct>[1]) => {
    setBusy(true);
    setOutcome({});
    const next = await runAct(draft.settle, run, words);
    if (next.notice) setSheet(null);
    setOutcome(next);
    setBusy(false);
  };
  const refusal: Refusal | undefined = refused
    ? refused.problem === 'unknown_type'
      ? {
          kind: 'missing',
          block: setup.label(refused.type),
          onRemove: () => {
            const at = editorIndex(draft.content.body, refused.index);
            if (body.editor && at >= 0) moveBlock(body.editor, setup.defs, at, 0);
          },
        }
      : refused.problem === 'invalid_settings'
        ? { kind: 'setting', block: setup.label(refused.type), field: refused.field }
        : { kind: 'other' }
    : undefined;
  const settings = block &&
    body.editor &&
    block.type !== 'paragraph' &&
    !body.editor.state.doc.maybeChild(selected)?.attrs.refused && (
      <BlockSettings
        at={selected}
        block={block}
        label={setup.label(block.type)}
        schema={setup.schema(block.type)}
        errors={refused?.issues[savedIndex(draft.content.body, selected)] ?? {}}
        onChange={(s) => body.editor && setBlockAt(body.editor, selected, s)}
        onMove={(step) => body.editor && moveBlock(body.editor, setup.defs, selected, step)}
        onPickImage={() => setSheet('media')}
      />
    );
  const picker = (
    <Picker
      groups={setup.groups(query, kindDef?.blocks ?? null)}
      query={query}
      onQuery={setQuery}
      sheet={phone}
      onClose={() => {
        body.setPicking(false);
        setQuery('');
        body.editor?.commands.focus();
      }}
      onPick={(type) => {
        if (body.editor) insertBlock(body.editor, setup.defs, type);
        body.setPicking(false);
        setQuery('');
        // An image is its file: choosing it is the next step.
        if (type === 'image') setSheet('media');
      }}
    />
  );
  return (
    <BlockLabels.Provider value={setup.label}>
      {library.fileInput}
      <EditorView
        isNew={!detail}
        title={draft.content.title}
        path={draft.content.path}
        onTitle={(title) => draft.change({ title })}
        onPath={(path) => draft.change({ path })}
        status={detail?.status ?? 'draft'}
        liveNo={null}
        saved={draft.savedAt}
        now={new Date().toISOString()}
        saving={draft.saving}
        notSaved={draft.state === 'failed' && !draft.stale}
        onRetry={() => void draft.retry()}
        problem={outcome.problem}
        canPublish={canPublish}
        refusal={refusal}
        stale={draft.stale}
        onReload={props.onReload}
        pathError={
          codeOf(failed) === 'path_taken' || codeOf(failed) === 'validation_failed'
            ? (failed as Error).message
            : undefined
        }
        notice={outcome.notice}
        busy={busy}
        onHistory={() => void draft.flush().then(props.onHistory)}
        onPreview={() =>
          void preview(
            () => window.open('', '_blank'),
            draft.settle,
            (itemId) => api.call(previewRecord, { params: { itemId } }),
            words,
          ).then(setOutcome)
        }
        onPublish={() =>
          void act((at, itemId) => api.call(c.publishRecord, { params: { itemId }, body: at }))
        }
        onSchedule={() => setSheet('schedule')}
        onAsk={() => setSheet('ask')}
        phone={phone}
        body={
          <>
            <BodyCanvas body={body} picker={picker} />
            {phone && settings}
          </>
        }
        settings={settings}
        sheet={
          sheet === 'schedule' ? (
            <ScheduleSheet
              busy={busy}
              onClose={() => setSheet(null)}
              onSchedule={(when) =>
                void act((at, itemId) =>
                  api.call(c.scheduleRecord, {
                    params: { itemId },
                    body: { ...at, publishAt: when.toISOString() },
                  }),
                )
              }
            />
          ) : sheet === 'ask' ? (
            <AskEditorSheet
              busy={busy}
              onClose={() => setSheet(null)}
              onSend={(note) =>
                void act((at, itemId) =>
                  api.call(c.requestPublish, {
                    params: { itemId },
                    body: { ...at, ...(note ? { note } : {}) },
                  }),
                )
              }
            />
          ) : sheet === 'media' && block ? (
            <MediaPicker
              media={library.media}
              current={
                typeof block.settings.uploadId === 'string' ? block.settings.uploadId : undefined
              }
              onUpload={library.upload}
              uploading={library.uploading}
              failed={library.failed}
              onClose={() => setSheet(null)}
              onUse={(uploadId, alt) => {
                if (body.editor) setBlockAt(body.editor, selected, { uploadId, alt });
                setSheet(null);
              }}
            />
          ) : undefined
        }
      />
    </BlockLabels.Provider>
  );
}
