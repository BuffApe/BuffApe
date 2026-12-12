// The body as Tiptap edits it: one top-level node per block (the converter's document), a drag
// handle beside the block under the pointer, "/" on an empty line opening the picker, and each
// non-text block drawn by `FormBlockView`. `useBodyEditor` owns the editor; `BodyCanvas` draws it.
import { Icon } from '@buffcore/admin-shell';
import type { BlockDefinitions, SavedBlock } from '@buffcore/contracts/content';
import { useLocale, useT } from '@buffcore/i18n/react';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { type Editor, EditorContent, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import { type ReactNode, useRef, useState } from 'react';
import { headingText, paragraphText } from '../parts.tsx';
import { onEmptyLine, selectedIndex, soundDoc } from './commands.ts';
import { toBlocks, toDoc } from './convert.ts';
import { FormBlockView } from './FormBlockView.tsx';
import { editorSchema } from './schema.ts';

export interface BodyEditor {
  editor: Editor | null;
  /** The picker is open (after "/" or "Add a block"). */
  picking: boolean;
  setPicking: (open: boolean) => void;
  /** The selected block's index, when one is. */
  selected: number;
}

export function useBodyEditor(
  body: readonly SavedBlock[],
  defs: BlockDefinitions,
  onChange: (body: SavedBlock[]) => void,
  /** A pasted block was left out: its settings don't pass its schema. */
  onDropped: () => void = () => {},
): BodyEditor {
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState(-1);
  const editorRef = useRef<Editor | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const dropped = useRef(onDropped);
  dropped.current = onDropped;
  const editor = useEditor(
    {
      extensions: editorSchema(ReactNodeViewRenderer(FormBlockView), defs, () => dropped.current()),
      content: toDoc(body, defs),
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      editorProps: {
        attributes: { 'aria-multiline': 'true', role: 'textbox' },
        handleKeyDown: (_view, event) => {
          if (event.key !== '/' || !editorRef.current || !onEmptyLine(editorRef.current))
            return false;
          event.preventDefault();
          setPicking(true);
          return true;
        },
      },
      onUpdate: ({ editor: e }) => {
        if (!soundDoc(e, defs)) changed.current(toBlocks(e.getJSON()));
      },
      onSelectionUpdate: ({ editor: e }) => setSelected(selectedIndex(e)),
    },
    [],
  );
  editorRef.current = editor;
  return { editor, picking, setPicking, selected };
}

/** P1's canvas: the blocks, the drag handle, and under them the hint, "Add a block" or the picker. */
export function BodyCanvas({ body, picker }: { body: BodyEditor; picker: ReactNode }) {
  const t = useT();
  // The handle sits before each block: on its left, or its right when the page reads right to left.
  const placement = useLocale().dir === 'rtl' ? 'right-start' : 'left-start';
  const { editor } = body;
  if (!editor) return null;
  const empty = editor.isEmpty;
  return (
    <div className="publish-editor" style={{ display: 'grid', gap: 'var(--space-2)', minWidth: 0 }}>
      <style>{EDITOR_CSS}</style>
      <DragHandle editor={editor} computePositionConfig={{ placement, strategy: 'absolute' }}>
        <span
          title={t('publish.admin.block.move')}
          style={{
            display: 'grid',
            placeItems: 'center',
            inlineSize: 'var(--control-lg)',
            blockSize: 'var(--control-lg)',
            color: 'var(--text-muted)',
            cursor: 'grab',
          }}
        >
          <Icon name="menu" size="var(--icon-sm)" />
        </span>
      </DragHandle>
      <EditorContent editor={editor} />
      {body.picking ? (
        picker
      ) : (
        <button
          type="button"
          onClick={() => body.setPicking(true)}
          style={{
            display: 'flex',
            gap: 'var(--space-2)',
            alignItems: 'center',
            minBlockSize: 'var(--control-lg)',
            padding: 'var(--space-2)',
            border: 0,
            background: 'none',
            color: 'var(--text-muted)',
            fontSize: 'var(--font-size-body)',
            cursor: 'pointer',
            textAlign: 'start',
          }}
        >
          <Icon name="plus" size="var(--icon-sm)" />
          <span>{empty ? t('publish.admin.edit.hint') : t('publish.admin.edit.addBlock')}</span>
        </button>
      )}
    </div>
  );
}

const css = (o: object) =>
  Object.entries(o)
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`)
    .join(';');

/** Text blocks look as P1 draws them; each block keeps P1's padding and its selected ring. */
const EDITOR_CSS = `
.publish-editor{position:relative}
.publish-editor .drag-handle{top:0;left:0}
.publish-editor .ProseMirror{display:grid;gap:var(--space-2);outline:none;min-block-size:var(--control-lg)}
.publish-editor .ProseMirror>*{padding:var(--space-2);border-radius:var(--radius-control)}
.publish-editor .ProseMirror :is(h2,h3,h4){${css(headingText)}}
.publish-editor .ProseMirror p{${css(paragraphText)}}
.publish-editor .ProseMirror>.ProseMirror-selectednode{outline:var(--focus-ring-width) solid var(--focus-ring);background:var(--surface-selected)}
.publish-editor .ProseMirror:focus-visible{outline:var(--focus-ring-width) solid var(--focus-ring);outline-offset:var(--space-1)}
`;
