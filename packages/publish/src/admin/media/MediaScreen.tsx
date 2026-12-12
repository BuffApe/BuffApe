// The media library's screen, and the library as the editor's picker reads it: the view wired to
// the media routes and to uploads. Writers add and describe; editors also remove.
import { Banner, ErrorState, Loading, useAdmin, useDescribeError } from '@buffcore/admin-shell';
import { CONTENT_ACTIONS } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useRef, useState } from 'react';
import { Thumb } from '../parts.tsx';
import * as m from './contract.ts';
import { MEDIA_TYPES, uploadFile } from './files.ts';
import { MediaThumb } from './MediaThumb.tsx';
import { MediaView } from './MediaView.tsx';
import { MediumSheet } from './sheets.tsx';

/** The library and an upload button's hidden file input; `upload` resolves to the new ID. */
export function useMediaLibrary() {
  const { api } = useAdmin();
  const describe = useDescribeError();
  const list = useRoute(api, m.listMedia, { query: {} });
  const add = useAction(api, m.uploadMedia, [m.listMedia.path]);
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  /** Why the last upload failed, in the person's words; null when it didn't. */
  const [failed, setFailed] = useState<string | null>(null);
  const [added, setAdded] = useState<string>();
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setFailed(null);
    try {
      const uploadId = await uploadFile(api, file);
      await add.mutateAsync({ body: { uploadId, alt: '', title: file.name } });
      setAdded(uploadId);
    } catch (error) {
      setFailed(describe(error));
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  };
  const fileInput = (
    <input
      ref={input}
      type="file"
      accept={MEDIA_TYPES}
      hidden
      onChange={(e) => void onFile(e.target.files?.[0])}
    />
  );
  return {
    list,
    media: list.data?.items ?? [],
    upload: () => input.current?.click(),
    uploading,
    failed,
    added,
    fileInput,
  };
}

function Library() {
  const t = useT();
  const { api, me } = useAdmin();
  const describe = useDescribeError();
  const library = useMediaLibrary();
  const [search, setSearch] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const [open, setOpen] = useState<string>();
  const [inUse, setInUse] = useState<string[]>();
  const alt = useAction(api, m.setMediaAlt, [m.listMedia.path]);
  const remove = useAction(api, m.removeMedia, [m.listMedia.path]);
  const roles = me.operator?.roles ?? [];
  const canRemove = CONTENT_ACTIONS.remove_media.roles.some((r) => roles.includes(r));
  const item = library.media.find((x) => x.uploadId === open);
  const close = () => {
    setOpen(undefined);
    setInUse(undefined);
  };
  const { list } = library;
  return (
    <>
      {library.fileInput}
      <MediaView
        media={library.media}
        search={search}
        onSearch={setSearch}
        missingOnly={missingOnly}
        onMissingOnly={setMissingOnly}
        onUpload={library.upload}
        uploading={library.uploading}
        onOpen={setOpen}
        state={
          list.isPending ? (
            <Loading />
          ) : list.error ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : library.failed ? (
            <Banner tone="error">
              {t('publish.admin.media.uploadFailed', { reason: library.failed })}
            </Banner>
          ) : remove.error && !inUse ? (
            <Banner tone="error">{describe(remove.error)}</Banner>
          ) : undefined
        }
        sheet={
          item && (
            <MediumSheet
              item={item}
              canRemove={canRemove}
              inUse={inUse}
              busy={alt.isPending || remove.isPending}
              onClose={close}
              onSave={(text) =>
                alt.mutate(
                  { params: { uploadId: item.uploadId }, body: { alt: text } },
                  { onSuccess: close },
                )
              }
              onRemove={() =>
                remove.mutate(
                  { params: { uploadId: item.uploadId }, body: {} },
                  {
                    onSuccess: close,
                    onError: (e) => {
                      const records = (e as { details?: { records?: { path: string }[] } }).details
                        ?.records;
                      if (records) setInUse(records.map((r) => r.path));
                    },
                  },
                )
              }
            />
          )
        }
      />
    </>
  );
}

export function MediaScreen() {
  return (
    <Thumb.Provider value={MediaThumb}>
      <Library />
    </Thumb.Provider>
  );
}
