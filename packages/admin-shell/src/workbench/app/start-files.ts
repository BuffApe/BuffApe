// The start page's files as state: read plan/sources/ (and the host's idea) once on opening, add
// what is picked or dropped (the caps checked here first, so a folder past them is never read into
// the page), set aside a file whose line looks like a key (leaving it out by default) and act on
// the person's choice, and remove before the start.
import {
  SOURCES_MAX_BYTES,
  SOURCES_MAX_FILES,
  type StartSource,
} from '@buffcore/contracts/workbench';
import { useEffect, useRef, useState } from 'react';
import type {
  StartFilesView,
  StartRefusal,
  StartSecret,
} from '../studio/loop/start-files/types.ts';
import { totalBytes } from '../studio/loop/start-files/types.ts';
import { base64, droppedFiles, pickedFiles } from './sources.ts';
import type { StartSourcesApi } from './start-sources.ts';

type Encoded = { path: string; data: string };
type Held = StartSecret & { file: Encoded };

/** What an addition is called in a refusal: its one file or folder, or its first. */
const batchName = (batch: readonly { path: string }[]) => {
  const first = batch[0]?.path ?? '';
  const cut = first.indexOf('/');
  return cut < 0 ? first : first.slice(0, cut + 1);
};

export function useStartFiles(api?: StartSourcesApi) {
  const [files, setFiles] = useState<readonly StartSource[]>([]);
  const [came, setCame] = useState(false);
  const [idea, setIdea] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<StartRefusal>();
  const [secrets, setSecrets] = useState<readonly Held[]>([]);
  const held = useRef(api);
  held.current = api;
  useEffect(() => {
    // Every answer is kept (the host's idea stays on the server until the brief starts).
    void held.current?.list().then((answer) => {
      if (!answer) return;
      if (answer.files.length) {
        setFiles(answer.files);
        setCame(true);
      }
      if (answer.idea) setIdea(answer.idea);
    });
  }, []);
  const take = (answer: Awaited<ReturnType<StartSourcesApi['add']>>, name: string) => {
    if ('files' in answer) return void setFiles(answer.files);
    setRefusal({ kind: 'error', name, text: answer.error });
  };
  const add = async (batch: { path: string; file: Blob }[]) => {
    if (!api || !batch.length) return;
    const bytes = batch.reduce((sum, { file }) => sum + file.size, 0);
    const total = totalBytes(files) + bytes;
    const name = batchName(batch);
    setRefusal(undefined);
    if (total > SOURCES_MAX_BYTES || files.length + batch.length > SOURCES_MAX_FILES)
      return setRefusal({ kind: 'over', name, count: batch.length, bytes, total });
    setBusy(true);
    let pending: Encoded[] = await Promise.all(
      batch.map(async ({ path, file }) => ({ path, data: base64(await file.arrayBuffer()) })),
    );
    const found: Held[] = [];
    // A file whose line looks like a key is set aside and the rest come in; each retry drops one.
    while (pending.length) {
      const answer = await api.add(pending);
      const secret = 'secret' in answer ? answer.secret : undefined;
      const file = secret && pending.find(({ path }) => path === secret.path);
      if (!secret || !file) {
        take(answer, name);
        break;
      }
      found.push({ ...secret, choice: 'leave', file });
      pending = pending.filter((item) => item !== file);
    }
    setSecrets((current) => [
      ...current.filter((item) => !found.some((next) => next.path === item.path)),
      ...found,
    ]);
    setBusy(false);
  };
  const choose = async (path: string, choice: StartSecret['choice']) => {
    const secret = secrets.find((item) => item.path === path);
    if (!api || !secret || secret.choice === choice) return;
    setSecrets((current) =>
      current.map((item) => (item.path === path ? { ...item, choice } : item)),
    );
    setBusy(true);
    take(choice === 'keep' ? await api.add([secret.file], [path]) : await api.remove(path), path);
    setBusy(false);
  };
  const remove = async (path: string) => {
    if (!api) return;
    setBusy(true);
    take(await api.remove(path.replace(/\/$/, '')), path);
    // A folder (ending in `/`) takes the keys found inside it; a file only its own.
    setSecrets((current) =>
      current.filter(
        (item) => item.path !== path && !(path.endsWith('/') && item.path.startsWith(path)),
      ),
    );
    setBusy(false);
  };
  const pick = (folder: boolean) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (folder) input.webkitdirectory = true;
    input.onchange = () => void add(pickedFiles(input.files));
    input.click();
  };
  const view: StartFilesView | undefined = api && {
    files,
    came,
    busy,
    refusal,
    secrets: secrets.map(({ file: _, ...secret }) => secret),
    onPick: pick,
    onDrop: (data) => void droppedFiles(data).then(add, () => undefined),
    onRemove: (path) => void remove(path),
    onSecret: (path, choice) => void choose(path, choice),
    onDismiss: () => setRefusal(undefined),
  };
  return { view, idea };
}
