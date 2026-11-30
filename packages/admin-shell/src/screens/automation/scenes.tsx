// Dials and Playbooks for prototype scenes (v0.6, version P2): the dials, one dial's sheet, asking
// before a change, and the playbooks. Development only: exported through
// `@buffcore/admin-shell/prototype`.
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { DialSheet, useDialConfirms } from './DialSheet.tsx';
import { DialsView, type DialsViewProps } from './DialsView.tsx';
import { PlaybooksView, PlaybookView } from './PlaybooksView.tsx';
import type { Dial } from './types.ts';

export type * from './types.ts';
export { DialsView, PlaybooksView, PlaybookView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

export interface DialsSceneProps extends Omit<DialsViewProps, 'onChange' | 'overlay'> {
  /** The action whose dial is being changed (its key), and the level picked. */
  change?: { key: string; to: Dial };
  /** Ask before the change, instead of showing the sheet. */
  asking?: boolean;
}

/** Dials; with `change`, that action's sheet, or with `asking`, the question before it. */
export function DialsScene({ change, asking, ...page }: DialsSceneProps) {
  const confirms = useDialConfirms();
  const row = change && page.dials.find((d) => d.key === change.key);
  const words = row && change && confirms.change(row, change.to);
  const overlay =
    row && change ? (
      asking && words ? (
        <ConfirmDialog
          title={words.title}
          changes={words.changes}
          ok={words.ok}
          {...(words.undo ? { undo: words.undo } : {})}
          onOk={noop}
          onCancel={noop}
        />
      ) : (
        <DialSheet row={row} value={change.to} onValue={noop} onSave={noop} onClose={noop} />
      )
    ) : null;
  return <DialsView {...page} onChange={noop} overlay={overlay} />;
}
