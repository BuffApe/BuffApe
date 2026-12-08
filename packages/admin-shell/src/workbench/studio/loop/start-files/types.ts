// What the start page's files show: plan/sources/'s files, whether they came with the project, and
// the refusals of the last addition (over the budget, a line that looks like a key, any other).
import type { StartSource } from '@buffcore/contracts/workbench';

/** A line that looks like a key: its file and line, the rule's name, never the value. */
export interface StartSecret {
  path: string;
  line: number;
  rule: string;
  /** A copy without it can be kept; otherwise the file can only be left out. */
  cut?: boolean;
  /** Leave the file out (the default) or keep it without that line. */
  choice: 'leave' | 'keep';
}

export type StartRefusal =
  | { kind: 'over'; name: string; count: number; bytes: number; total: number }
  | { kind: 'error'; name: string; text: string };

export interface StartFilesView {
  files: readonly StartSource[];
  /** The files (or the idea) were there when the page opened: a host brought them. */
  came?: boolean;
  busy?: boolean;
  refusal?: StartRefusal;
  secrets?: readonly StartSecret[];
  /** Opens the picker for files, or for a folder. */
  onPick?: (folder: boolean) => void;
  onDrop?: (data: DataTransfer) => void;
  /** Removes a file, or a folder (its name ending in `/`), from plan/sources/. */
  onRemove?: (path: string) => void;
  onSecret?: (path: string, choice: StartSecret['choice']) => void;
  onDismiss?: () => void;
}

/** A row of the list: a file at the top of plan/sources/, or a folder with its files counted. */
export interface StartFileRow {
  name: string;
  bytes: number;
  folder?: number;
  unread?: boolean;
}

export function fileRows(files: readonly StartSource[]): StartFileRow[] {
  const rows = new Map<string, StartFileRow>();
  for (const file of files) {
    const cut = file.path.indexOf('/');
    const name = cut < 0 ? file.path : `${file.path.slice(0, cut + 1)}`;
    const row = rows.get(name);
    if (cut < 0) rows.set(name, { name, bytes: file.bytes, unread: !file.read });
    else if (row)
      rows.set(name, { ...row, bytes: row.bytes + file.bytes, folder: (row.folder ?? 0) + 1 });
    else rows.set(name, { name, bytes: file.bytes, folder: 1 });
  }
  return [...rows.values()];
}

export const totalBytes = (files: readonly { bytes: number }[]) =>
  files.reduce((sum, file) => sum + file.bytes, 0);
