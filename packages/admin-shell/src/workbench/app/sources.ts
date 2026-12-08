// Files and folders a person drops or picks in the planning chat. They wait as chips; on Send they
// go to plan/sources/ (the server's one implementation, with its caps and checks), and the message
// names them to the agent with a `sources` attachment. A refusal keeps the words and the chips.
import {
  type Attachment,
  SOURCES_MAX_BYTES,
  SOURCES_MAX_FILES,
  type SourcesAnswer,
} from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { useState } from 'react';
import type { StudioAttachment, StudioFrameProps } from '../studio/types.ts';
import type { StudioActions } from './actions.ts';

export interface PendingSource {
  id: string;
  path: string;
  file: Blob;
}

type Entry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (done: (file: File) => void, failed: (error: unknown) => void) => void;
  createReader?: () => {
    readEntries: (done: (entries: Entry[]) => void, failed: (error: unknown) => void) => void;
  };
};

/** Left out as the command leaves them out: history, installed packages and hidden files. */
const skipped = (name: string) => name === 'node_modules' || name.startsWith('.');

async function entryFiles(entry: Entry, path: string): Promise<{ path: string; file: Blob }[]> {
  if (entry.isFile && entry.file) {
    const read = entry.file.bind(entry);
    return [{ path, file: await new Promise<File>((done, failed) => read(done, failed)) }];
  }
  if (!entry.isDirectory || !entry.createReader) return [];
  const reader = entry.createReader();
  const children: Entry[] = [];
  // A folder reader hands its entries over in batches until one comes back empty.
  for (;;) {
    const batch = await new Promise<Entry[]>((done, failed) => reader.readEntries(done, failed));
    if (!batch.length) break;
    children.push(...batch);
  }
  const nested = await Promise.all(
    children
      .filter((child) => !skipped(child.name))
      .map((child) => entryFiles(child, `${path}/${child.name}`)),
  );
  return nested.flat();
}

/** A drop's files, folders walked with their paths; a browser without entries gives the files. */
export async function droppedFiles(data: DataTransfer): Promise<{ path: string; file: Blob }[]> {
  const items = [...(data.items ?? [])].filter((item) => item.kind === 'file');
  const entries = items.map((item) => item.webkitGetAsEntry?.() as Entry | null | undefined);
  if (entries.length && entries.every(Boolean))
    return (
      await Promise.all(
        (entries as Entry[])
          .filter((entry) => !skipped(entry.name))
          .map((entry) => entryFiles(entry, entry.name)),
      )
    ).flat();
  return pickedFiles(data.files);
}

/** Picked files; a picked folder's keep their path inside it. */
export function pickedFiles(files: FileList | readonly File[] | null) {
  return [...(files ?? [])]
    .map((file) => ({ path: file.webkitRelativePath || file.name, file }))
    .filter(({ path }) => !path.split('/').some(skipped));
}

export function base64(bytes: ArrayBuffer): string {
  let text = '';
  const view = new Uint8Array(bytes);
  for (let at = 0; at < view.length; at += 0x8000)
    text += String.fromCharCode(...view.subarray(at, at + 0x8000));
  return btoa(text);
}

/** The pending files of one composer, and the send step that brings them in first. */
export function useSourceFiles(actions: Pick<StudioActions, 'sources'>, t: T) {
  const [files, setFiles] = useState<readonly PendingSource[]>([]);
  const [error, setError] = useState<string>();
  const add = (more: { path: string; file: Blob }[]) => {
    setError(undefined);
    setFiles((current) => [
      ...current.filter((item) => !more.some((next) => next.path === item.path)),
      ...more.map((item) => ({ ...item, id: `${item.path}:${Date.now()}` })),
    ]);
  };
  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.onchange = () => add(pickedFiles(input.files));
    input.click();
  };
  const attach = (data?: DataTransfer) => {
    if (!data) return pick();
    void droppedFiles(data).then(
      (dropped) => dropped.length && add(dropped),
      () => undefined,
    );
  };
  /** Bring the pending files in for chat `id`: the attachment naming them, false on a refusal. */
  const bring = async (id: string): Promise<Attachment | false | undefined> => {
    if (!files.length || !actions.sources) return undefined;
    // The caps checked here first, so a folder past them is never read into the page.
    const bytes = files.reduce((sum, { file }) => sum + file.size, 0);
    const over =
      files.length > SOURCES_MAX_FILES
        ? t('studio.drawn.sourcesFiles', { max: SOURCES_MAX_FILES, count: files.length })
        : bytes > SOURCES_MAX_BYTES
          ? t('studio.drawn.sourcesBytes', { max: SOURCES_MAX_BYTES / 1024 / 1024 })
          : undefined;
    if (over) {
      setError(over);
      return false;
    }
    const answer: SourcesAnswer | string = await actions.sources(
      id,
      await Promise.all(
        files.map(async ({ path, file }) => ({ path, data: base64(await file.arrayBuffer()) })),
      ),
    );
    if (typeof answer === 'string') {
      setError(answer || undefined);
      return false;
    }
    setFiles([]);
    return answer.added.length ? { kind: 'sources', paths: answer.added } : undefined;
  };
  const chips: StudioAttachment[] = files.map(({ id, path }) => ({ id, kind: 'file', name: path }));
  const remove = (id: string) => setFiles((current) => current.filter((item) => item.id !== id));
  return { chips, error, attach, remove, bring };
}

/** The composer of a planning chat takes files: its chips, its refusal, its picker and drop. */
export function withSources(
  frame: Pick<StudioFrameProps, 'agent' | 'onAttach' | 'onRemoveAttachment'>,
  sources?: ReturnType<typeof useSourceFiles>,
): void {
  if (!sources) return;
  frame.onAttach = sources.attach;
  frame.onRemoveAttachment = sources.remove;
  frame.agent = {
    ...frame.agent,
    attachments: sources.chips,
    ...(sources.error ? { attachmentMessage: sources.error } : {}),
  };
}
