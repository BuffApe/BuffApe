// @vitest-environment jsdom
// The Content views used as a person uses them, in the DOM: filters and opening a record, the
// picker's keys, a block's settings form, the media library's controls; and what a refused save
// means on screen.
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import type { SavedBlock } from '@buffcore/contracts/content';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorView } from './editor/EditorView.tsx';
import { ListView } from './editor/ListView.tsx';
import { Picker } from './editor/Picker.tsx';
import { codeOf, refusedOf } from './editor/refusals.ts';
import { BlockSettings, SettingsPanel } from './editor/SettingsPanel.tsx';
import { savable } from './editor/useDraft.ts';
import { HistoryView } from './history/HistoryView.tsx';
import en from './i18n/en.ts';
import { MediaTile, MediaView } from './media/MediaView.tsx';
import {
  BlockDrawing,
  MediumPicture,
  MissingBlock,
  Picture,
  useNarrow,
  WithData,
} from './parts.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const translator = createI18n({ catalogs: [adminCatalog, { en }], locale: 'en' });
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
});

function mount(ui: ReactNode) {
  const el = document.createElement('div');
  document.body.append(el);
  root = createRoot(el);
  act(() => root?.render(<I18nProvider translator={translator}>{ui}</I18nProvider>));
  return el;
}
const byLabel = <E extends Element>(el: Element, label: string) => {
  const labels = [...el.querySelectorAll('label')];
  const id = (
    labels.find((l) => l.textContent?.trim() === label) ??
    labels.find((l) => l.textContent?.includes(label))
  )?.htmlFor;
  return el.querySelector(`#${CSS.escape(id ?? 'none')}`) as E;
};
const button = (el: Element, name: string) =>
  [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(name)) as HTMLElement;
const click = (target: Element) =>
  act(() => void target.dispatchEvent(new MouseEvent('click', { bubbles: true })));
function type(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(input);
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(input, value);
    input.dispatchEvent(
      new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
}
const blur = (target: Element) =>
  act(() => void target.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
const key = (target: Element, name: string) =>
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));

const ID = '01900000-0000-7000-8000-0000000000';

describe('the list', () => {
  it('passes filters on and opens a record', () => {
    const onFilters = vi.fn();
    const onOpen = vi.fn();
    const records = [
      {
        itemId: `${ID}a1`,
        kind: 'doc',
        key: 'docs.a',
        locale: 'en',
        sourceItemId: null,
        status: 'draft' as const,
        path: '/docs/a',
        title: 'A',
        liveVersionId: null,
        draftVersionId: null,
        publishAt: null,
        publishedAt: null,
        updatedAt: '2026-12-09T09:05:00.000Z',
      },
    ];
    const filters = { search: '', status: '', kind: '' };
    const el = mount(
      <ListView
        records={records}
        kinds={['doc', 'post']}
        filters={filters}
        onFilters={onFilters}
        onOpen={onOpen}
        onNew={vi.fn()}
      />,
    );
    type(byLabel(el, 'Search pages'), 'abc');
    type(byLabel(el, 'Status'), 'draft');
    type(byLabel(el, 'Kind'), 'post');
    expect(onFilters.mock.calls.map((c) => c[0])).toEqual([
      { ...filters, search: 'abc' },
      { ...filters, status: 'draft' },
      { ...filters, kind: 'post' },
    ]);
    const row = [...el.querySelectorAll('[role="row"], li, tr, a, button')].find(
      (r) => r.textContent?.includes('/docs/a') && !r.textContent.includes('Title'),
    );
    if (row) click(row);
    expect(onOpen).toHaveBeenCalledWith(`${ID}a1`);
  });
});

describe('the picker', () => {
  it('moves with the arrows, adds with Enter or a click, closes with Esc', () => {
    const onPick = vi.fn();
    const onClose = vi.fn();
    const onQuery = vi.fn();
    const groups = [
      {
        group: 'text',
        label: 'Text',
        items: [
          { type: 'paragraph', label: 'Paragraph' },
          { type: 'heading', label: 'Heading' },
        ],
      },
      { group: 'docs', label: 'docs', items: [{ type: 'docs.callout', label: 'Callout' }] },
    ];
    const el = mount(
      <Picker groups={groups} query="" onQuery={onQuery} onPick={onPick} onClose={onClose} />,
    );
    const list = el.querySelector('[role="listbox"]') as Element;
    key(list, 'ArrowDown');
    key(list, 'ArrowDown');
    key(list, 'ArrowUp');
    key(list, 'Enter');
    expect(onPick).toHaveBeenLastCalledWith('heading');
    click([...el.querySelectorAll('[role="option"]')][2] as Element);
    expect(onPick).toHaveBeenLastCalledWith('docs.callout');
    key(list, 'x');
    key(list, 'Escape');
    expect(onClose).toHaveBeenCalled();
    type(byLabel(el, 'Find a block'), 'call');
    expect(onQuery).toHaveBeenCalledWith('call');
    act(() => root?.unmount());
    root = undefined;
    const sheet = mount(
      <Picker groups={groups} query="" onQuery={onQuery} onPick={onPick} onClose={onClose} sheet />,
    );
    click(sheet.querySelector('[role="presentation"]') as Element);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('a block’s settings', () => {
  it('edits each kind of field, the heading’s level, an image, and moves', () => {
    const onChange = vi.fn();
    const onMove = vi.fn();
    const onPickImage = vi.fn();
    const block: SavedBlock = {
      type: 'docs.card',
      version: 1,
      settings: { tone: 'tip', title: 'Hi', n: 2, on: false, tags: ['a'], body: 'x' },
    };
    const schema = {
      properties: {
        tone: { type: 'string', enum: ['info', 'tip'] },
        title: { type: 'string', maxLength: 80 },
        n: { type: 'integer' },
        on: { type: 'boolean' },
        tags: { type: 'array' },
        body: { type: 'string', maxLength: 5000 },
      },
    };
    const el = mount(
      <SettingsPanel
        block={block}
        label="Card"
        schema={schema}
        errors={{}}
        onChange={onChange}
        onMove={onMove}
        onPickImage={onPickImage}
      />,
    );
    type(byLabel(el, 'Tone'), 'info');
    type(byLabel(el, 'Title'), 'Yo');
    type(byLabel(el, 'N'), '');
    type(byLabel(el, 'N'), '5');
    type(byLabel(el, 'On'), 'true');
    const tags = byLabel<HTMLTextAreaElement>(el, 'Tags');
    type(tags, '["b"]');
    expect(onChange).toHaveBeenCalledTimes(5);
    blur(tags);
    type(tags, '[not json');
    blur(tags);
    expect(el.textContent).toContain('This isn’t valid JSON, so it wasn’t kept.');
    type(byLabel(el, 'Body'), 'Long words');
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([
      { ...block.settings, tone: 'info' },
      { ...block.settings, title: 'Yo' },
      { ...block.settings, n: undefined },
      { ...block.settings, n: 5 },
      { ...block.settings, on: true },
      { ...block.settings, tags: ['b'] },
      { ...block.settings, body: 'Long words' },
    ]);
    for (const name of ['Move up', 'Move down', 'Remove block']) click(button(el, name));
    expect(onMove.mock.calls.map((c) => c[0])).toEqual([-1, 1, 0]);
    act(() => root?.unmount());
    const heading: SavedBlock = { type: 'heading', version: 1, settings: { level: 2, text: 'T' } };
    const h = mount(
      <SettingsPanel
        block={heading}
        label="Heading"
        schema={null}
        errors={{}}
        onChange={onChange}
        onMove={onMove}
        onPickImage={onPickImage}
      />,
    );
    type(byLabel(h, 'Level'), '3');
    expect(onChange).toHaveBeenLastCalledWith({ level: 3, text: 'T' });
    act(() => root?.unmount());
    const image: SavedBlock = {
      type: 'image',
      version: 1,
      settings: { uploadId: `${ID}f1`, alt: '' },
    };
    const i = mount(
      <SettingsPanel
        block={image}
        label="Image"
        schema={null}
        errors={{}}
        onChange={onChange}
        onMove={onMove}
        onPickImage={onPickImage}
      />,
    );
    click(button(i, 'Choose an image'));
    type(byLabel(i, 'Alt text'), 'A cat');
    expect(onPickImage).toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith({ uploadId: `${ID}f1`, alt: 'A cat' });
    act(() => root?.unmount());
    const para: SavedBlock = { type: 'paragraph', version: 1, settings: { text: '' } };
    const none = mount(
      <SettingsPanel
        block={{ ...para, type: 'docs.empty' }}
        label="Empty"
        schema={null}
        errors={{}}
        onChange={onChange}
        onMove={onMove}
        onPickImage={onPickImage}
      />,
    );
    expect(none.textContent).toContain('This block has no settings.');
    act(() => root?.unmount());
    expect(
      mount(
        <SettingsPanel
          block={para}
          label="P"
          schema={null}
          errors={{}}
          onChange={onChange}
          onMove={onMove}
          onPickImage={onPickImage}
        />,
      ).textContent,
    ).toContain('Move up');
  });

  it('starts each block’s fields afresh when the selection moves to another block', () => {
    const steps = (id: string, title: string): SavedBlock => ({
      type: 'docs.steps',
      version: 1,
      id,
      settings: { steps: [{ title }] },
    });
    const schema = { properties: { steps: { type: 'array' } } };
    const panel = (block: SavedBlock, at: number) => (
      <I18nProvider translator={translator}>
        <BlockSettings
          at={at}
          block={block}
          label="Steps"
          schema={schema}
          errors={{}}
          onChange={vi.fn()}
          onMove={vi.fn()}
          onPickImage={vi.fn()}
        />
      </I18nProvider>
    );
    const el = mount(panel(steps('one', 'First'), 0));
    const field = () => byLabel<HTMLTextAreaElement>(el, 'Steps');
    type(field(), '[{"title":"half typed');
    act(() => root?.render(panel(steps('two', 'Second'), 1)));
    expect(field().value).toContain('Second');
    expect(field().value).not.toContain('half typed');
  });
});

describe('history and media', () => {
  it('chooses a version, restores and goes back', () => {
    const onSelect = vi.fn();
    const onRestore = vi.fn();
    const onBack = vi.fn();
    const versions = [
      {
        versionId: `${ID}d1`,
        versionNo: 3,
        state: 'previous' as const,
        savedBy: 'u',
        savedAt: '2026-12-01T09:05:00Z',
        publishedAt: null,
        title: 'T',
        path: '/t',
        changes: null,
      },
    ];
    const el = mount(
      <HistoryView
        title="T"
        versions={versions}
        selected={`${ID}d1`}
        body={null}
        onSelect={onSelect}
        onRestore={onRestore}
        onBack={onBack}
        label={(t) => t}
        who={(id) => id}
      />,
    );
    click(button(el, 'Version 3'));
    click(button(el, 'Restore this version'));
    click(button(el, 'Back to the page'));
    expect([onSelect, onRestore, onBack].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    expect(el.textContent).toContain('Restoring makes it your draft');
  });
  it('searches, filters, uploads and opens a medium', () => {
    const calls = { search: vi.fn(), missing: vi.fn(), upload: vi.fn(), open: vi.fn() };
    const media = [
      {
        uploadId: `${ID}e1`,
        alt: '',
        decorative: false,
        title: null,
        type: 'image/png',
        status: 'ready' as const,
        size: 1,
        createdAt: '2026-12-09T09:05:00Z',
        usedBy: { count: 0, records: [] },
      },
    ];
    const el = mount(
      <MediaView
        media={media}
        search=""
        onSearch={calls.search}
        missingOnly={false}
        onMissingOnly={calls.missing}
        onUpload={calls.upload}
        onOpen={calls.open}
      />,
    );
    type(byLabel(el, 'Search media'), 'cat');
    type(byLabel(el, 'Show'), 'missing');
    click(button(el, 'Upload'));
    click(button(el, 'Add alt text'));
    expect(calls.search).toHaveBeenCalledWith('cat');
    expect(calls.missing).toHaveBeenCalledWith(true);
    expect(calls.upload).toHaveBeenCalled();
    expect(calls.open).toHaveBeenCalledWith(`${ID}e1`);
  });
});

describe('the parts', () => {
  it('draws data in sentences, pictures, every block, and follows the phone width', () => {
    let narrow: boolean | undefined;
    const listeners: (() => void)[] = [];
    const list = {
      matches: true,
      addEventListener: (_: string, f: () => void) => listeners.push(f),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('matchMedia', () => list);
    function Probe() {
      narrow = useNarrow();
      return null;
    }
    const el = mount(
      <>
        <Probe />
        <WithData text="a⁣b⁣c" values={['X', 'Y']} />
        <Picture src="blob:x" />
        <MediumPicture uploadId="u" small />
        <BlockDrawing block={{ type: 'heading', version: 1, settings: {} }} label="H" />
        <BlockDrawing block={{ type: 'paragraph', version: 1, settings: {} }} label="P" />
        <BlockDrawing block={{ type: 'image', version: 1, settings: { alt: 'Cat' } }} label="I" />
        <BlockDrawing block={{ type: 'image', version: 1, settings: {} }} label="I" />
        <BlockDrawing block={{ type: 'docs.x', version: 1, settings: { a: 1 } }} label="X" />
      </>,
    );
    expect(narrow).toBe(true);
    list.matches = false;
    act(() => {
      for (const f of listeners) f();
    });
    expect(narrow).toBe(false);
    expect(el.textContent).toContain('aXbYc');
    expect(el.textContent).toContain('Cat');
    expect(el.textContent).toContain('No alt text');
    expect(el.querySelector('img')?.getAttribute('src')).toBe('blob:x');
    vi.unstubAllGlobals();
  });
});

describe('what a save sends', () => {
  it('leaves out an image still waiting for its file, and keeps the rest', () => {
    const body: SavedBlock[] = [
      { type: 'paragraph', version: 1, settings: { text: 'Hi' } },
      { type: 'image', version: 1, settings: {} },
      { type: 'image', version: 1, settings: { uploadId: `${ID}f1`, alt: '' } },
    ];
    expect(savable(body).map((b) => b.settings)).toEqual([
      { text: 'Hi' },
      { uploadId: `${ID}f1`, alt: '' },
    ]);
  });
});

describe('refusals', () => {
  it('reads the first block problem and every setting’s message', () => {
    const error = {
      code: 'invalid_settings',
      details: {
        problems: [
          {
            index: 2,
            type: 'docs.callout',
            version: 1,
            problem: 'invalid_settings',
            issues: [
              { path: 'tone', message: 'Bad' },
              { path: 'cards/0/title', message: 'Long' },
            ],
          },
          { index: 4, type: 'pricing', version: 1, problem: 'unknown_type' },
        ],
      },
    };
    expect(refusedOf(error)).toEqual({
      index: 2,
      problem: 'invalid_settings',
      type: 'docs.callout',
      field: 'tone',
      issues: { 2: { tone: 'Bad', cards: 'Long' } },
    });
    expect(refusedOf({ code: 'x' })).toBeNull();
    expect(refusedOf(null)).toBeNull();
    expect(
      refusedOf({
        details: { problems: [{ index: 0, type: 'p', version: 1, problem: 'not_allowed' }] },
      })?.field,
    ).toBe('');
    expect(codeOf(error)).toBe('invalid_settings');
    expect(codeOf(null)).toBeUndefined();
  });
});

describe('the rest of each view', () => {
  it('draws the editor saving, a notice and its settings beside it; a chosen tile; odd values', () => {
    const base = {
      isNew: false,
      title: 'T',
      path: '/t',
      onTitle: vi.fn(),
      onPath: vi.fn(),
      status: 'draft' as const,
      liveNo: null,
      saved: null,
      now: '2026-12-09T09:00:00Z',
      canPublish: true,
      onReload: vi.fn(),
      onPreview: vi.fn(),
      onSchedule: vi.fn(),
      onPublish: vi.fn(),
      onAsk: vi.fn(),
      onHistory: vi.fn(),
      body: <p>B</p>,
    };
    const el = mount(<EditorView {...base} saving notice="Done." settings={<p>SETTINGS</p>} />);
    expect(el.textContent).toContain('Saving');
    expect(el.textContent).toContain('Done.');
    expect(el.textContent).toContain('SETTINGS');
    act(() => root?.unmount());
    const media = {
      uploadId: `${ID}e1`,
      alt: '',
      decorative: false,
      title: null,
      type: 'image/png',
      status: 'ready' as const,
      size: 1,
      createdAt: '2026-12-09T09:05:00Z',
      usedBy: { count: 0, records: [] },
    };
    const open = vi.fn();
    const tile = mount(
      <>
        <MediaTile item={media} small chosen onOpen={open} />
        <MissingBlock name="Pricing" />
      </>,
    );
    expect(tile.querySelector('[aria-pressed="true"]')).not.toBeNull();
    expect(tile.textContent).toContain('Pricing');
    act(() => root?.unmount());
    const shownMissing = mount(
      <MediaView
        media={[media]}
        search=""
        onSearch={vi.fn()}
        missingOnly
        onMissingOnly={vi.fn()}
        onUpload={vi.fn()}
        onOpen={open}
      />,
    );
    expect(byLabel<HTMLSelectElement>(shownMissing, 'Show').value).toBe('missing');
    act(() => root?.unmount());
    const change = vi.fn();
    const odd = mount(
      <>
        <SettingsPanel
          block={{ type: 'docs.x', version: 1, settings: {} }}
          label="X"
          schema={{
            properties: { tone: { enum: ['a'] }, n: { type: 'number' }, s: { type: 'string' } },
          }}
          errors={{ s: 'Bad' }}
          onChange={change}
          onMove={vi.fn()}
          onPickImage={vi.fn()}
        />
        <SettingsPanel
          block={{ type: 'heading', version: 1, settings: {} }}
          label="H"
          schema={null}
          errors={{}}
          onChange={change}
          onMove={vi.fn()}
          onPickImage={vi.fn()}
        />
        <SettingsPanel
          block={{ type: 'image', version: 1, settings: {} }}
          label="I"
          schema={null}
          errors={{}}
          onChange={change}
          onMove={vi.fn()}
          onPickImage={vi.fn()}
        />
      </>,
    );
    expect(odd.textContent).toContain('Bad');
    expect(byLabel<HTMLSelectElement>(odd, 'Level').value).toBe('2');
    act(() => root?.unmount());
    const option = mount(
      <Picker
        groups={[{ group: 'text', label: 'Text', items: [{ type: 'paragraph', label: 'P' }] }]}
        query=""
        onQuery={vi.fn()}
        onPick={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const pressed = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    act(() => void option.querySelector('[role="option"]')?.dispatchEvent(pressed));
    expect(pressed.defaultPrevented).toBe(true);
  });
});
