// @vitest-environment node
// The Content screens' views as HTML, every word from the catalogs: the list, the editor as a
// writer and as an editor, P1's refusals, history and the media library; and the "/" picker.
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import type { ContentRecord, SavedBlock } from '@buffcore/contracts/content';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EditorView, type EditorViewProps } from './editor/EditorView.tsx';
import { filtered, ListView } from './editor/ListView.tsx';
import { Picker } from './editor/Picker.tsx';
import { SettingsPanel } from './editor/SettingsPanel.tsx';
import { HistoryView } from './history/HistoryView.tsx';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import type { MediaRow } from './media/contract.ts';
import { MediaView, shown } from './media/MediaView.tsx';

const html = (ui: ReactNode, locale = 'en') => {
  const translator = createI18n({ catalogs: [adminCatalog, { en, es }], locale, pseudo: true });
  return renderToStaticMarkup(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const noop = () => {};
const ID = '01900000-0000-7000-8000-0000000000';

const record = (n: number, patch: Partial<ContentRecord> = {}): ContentRecord => ({
  itemId: `${ID}a${n}`,
  kind: 'doc',
  key: `docs.p${n}`,
  locale: 'en',
  sourceItemId: null,
  status: 'draft',
  path: `/docs/page-${n}`,
  title: `Page ${n}`,
  liveVersionId: null,
  draftVersionId: `${ID}b${n}`,
  publishAt: null,
  publishedAt: null,
  updatedAt: '2026-12-09T09:05:00.000Z',
  ...patch,
});

describe('the list', () => {
  const records = [
    record(1),
    record(2, { status: 'published', liveVersionId: `${ID}c2` }),
    record(3, { status: 'scheduled', publishAt: '2026-12-15T08:00:00.000Z' }),
  ];
  const filters = { search: '', status: '', kind: '' };
  it('shows title, path, status and changes not live, in English and Spanish', () => {
    const page = words(
      html(
        <ListView
          records={records}
          kinds={['doc']}
          filters={filters}
          onFilters={noop}
          onOpen={noop}
          onNew={noop}
        />,
      ),
    );
    expect(page).toContain('Page 2');
    expect(page).toContain('/docs/page-3');
    expect(page).toContain('Changes not live');
    expect(page).toContain('Goes live');
    expect(page).not.toContain('All kinds');
    const es = words(
      html(
        <ListView
          records={records}
          kinds={['doc', 'post']}
          filters={filters}
          onFilters={noop}
          onOpen={noop}
          onNew={noop}
        />,
        'es',
      ),
    );
    expect(es).toContain('Nueva página');
    expect(es).toContain('Todos los tipos');
  });
  it('filters by words and status', () => {
    expect(filtered(records, { ...filters, search: 'PAGE-3' }).map((r) => r.title)).toEqual([
      'Page 3',
    ]);
    expect(filtered(records, { ...filters, status: 'published' }).map((r) => r.title)).toEqual([
      'Page 2',
    ]);
  });
});

const editorProps: EditorViewProps = {
  isNew: false,
  title: 'Install the CLI',
  path: '/docs/install-the-cli',
  onTitle: noop,
  onPath: noop,
  status: 'published',
  liveNo: 4,
  saved: '2026-12-09T09:05:00Z',
  now: '2026-12-09T09:08:00Z',
  canPublish: true,
  onReload: noop,
  onPreview: noop,
  onSchedule: noop,
  onPublish: noop,
  onAsk: noop,
  onHistory: noop,
  body: <p>body</p>,
};

describe('the editor', () => {
  it('says when the draft isn’t saved, with Retry, and why nothing was sent', () => {
    const page = words(
      html(<EditorView {...editorProps} notSaved onRetry={noop} problem="Nothing is saved yet." />),
    );
    expect(page).toContain('Not saved');
    expect(page).toContain('Retry');
    expect(page).toContain('Nothing is saved yet.');
    expect(words(html(<EditorView {...editorProps} notSaved />))).not.toContain('Retry');
  });

  it('lets an editor publish and schedule, and a writer only ask', () => {
    const asEditor = words(html(<EditorView {...editorProps} />));
    expect(asEditor).toContain('Publish');
    expect(asEditor).toContain('Schedule');
    expect(asEditor).not.toContain('Ask an editor');
    expect(asEditor).toContain(
      'Version 4 is live. This draft changes it. Draft saved 3 minutes ago',
    );
    const asWriter = words(html(<EditorView {...editorProps} canPublish={false} />));
    expect(asWriter).toContain('Ask an editor to publish');
    expect(asWriter).toContain('An editor publishes them.');
    expect(asWriter).not.toContain('>Publish<');
  });
  it('shows P1’s refusals, the stale draft and a new page', () => {
    const missing = words(
      html(
        <EditorView
          {...editorProps}
          refusal={{ kind: 'missing', block: 'Pricing table', onRemove: noop }}
        />,
      ),
    );
    expect(missing).toContain('Not published');
    expect(missing).toContain('The “Pricing table” block isn’t in the running release.');
    expect(missing).toContain('Remove it');
    const setting = words(
      html(
        <EditorView
          {...editorProps}
          refusal={{ kind: 'setting', block: 'Callout', field: 'tone' }}
        />,
      ),
    );
    expect(setting).toContain('a setting this release doesn’t accept: tone');
    expect(words(html(<EditorView {...editorProps} refusal={{ kind: 'other' }} />))).toContain(
      'as it is',
    );
    expect(words(html(<EditorView {...editorProps} stale />))).toContain('Reload');
    const fresh = words(html(<EditorView {...editorProps} isNew saved={null} />));
    expect(fresh).toContain('New page');
    expect(fresh).toContain('Draft, not saved yet');
  });
  it('draws a true switch and a long text setting', () => {
    const block: SavedBlock = { type: 'docs.card', version: 1, settings: { on: true } };
    const schema = {
      properties: { on: { type: 'boolean' }, body: { type: 'string', maxLength: 900 } },
    };
    const panel = html(
      <SettingsPanel
        block={block}
        label="Card"
        schema={schema}
        errors={{}}
        onChange={noop}
        onMove={noop}
        onPickImage={noop}
      />,
    );
    expect(panel).toContain('<textarea');
    expect(panel).toMatch(/<option value="true" selected/);
  });

  it('draws a block’s settings from its schema, with a refused setting under its field', () => {
    const block: SavedBlock = {
      type: 'docs.callout',
      version: 1,
      settings: { tone: 'danger', title: 'Hi' },
    };
    const schema = {
      type: 'object',
      properties: { tone: { type: 'string', enum: ['info', 'tip'] }, title: { type: 'string' } },
    };
    const panel = words(
      html(
        <SettingsPanel
          block={block}
          label="Callout"
          schema={schema}
          errors={{ tone: 'Invalid option' }}
          onChange={noop}
          onMove={noop}
          onPickImage={noop}
        />,
      ),
    );
    expect(panel).toContain('Callout settings');
    expect(panel).toContain('Invalid option');
    expect(panel).toContain('Move up');
    const image: SavedBlock = { type: 'image', version: 1, settings: { alt: '' } };
    expect(
      words(
        html(
          <SettingsPanel
            block={image}
            label="Image"
            schema={null}
            errors={{}}
            onChange={noop}
            onMove={noop}
            onPickImage={noop}
          />,
        ),
      ),
    ).toContain('Choose an image');
  });
  it('lists the picker’s groups with the keys to use it', () => {
    const groups = [
      { group: 'text', label: 'Text', items: [{ type: 'heading', label: 'Heading' }] },
    ];
    const list = words(
      html(<Picker groups={groups} query="" onQuery={noop} onPick={noop} onClose={noop} />),
    );
    expect(list).toContain('Heading');
    expect(list).toContain('A section title');
    expect(list).toContain('Enter');
    expect(
      words(html(<Picker groups={[]} query="zz" onQuery={noop} onPick={noop} onClose={noop} />)),
    ).toContain('No block matches.');
  });
});

describe('history and media', () => {
  it('names the draft a restore replaces', () => {
    const versions = [
      {
        versionId: `${ID}d2`,
        versionNo: 5,
        state: 'draft' as const,
        savedBy: 'u1',
        savedAt: '2026-12-09T09:05:00Z',
        publishedAt: null,
        title: 'T',
        path: '/docs/t',
        changes: null,
      },
      {
        versionId: `${ID}d1`,
        versionNo: 3,
        state: 'live' as const,
        savedBy: 'u2',
        savedAt: '2026-12-01T09:05:00Z',
        publishedAt: null,
        title: 'T',
        path: '/docs/t',
        changes: null,
      },
    ];
    const body: SavedBlock[] = [
      { type: 'paragraph', version: 1, settings: { text: 'Old words.' } },
    ];
    const page = words(
      html(
        <HistoryView
          title="T"
          versions={versions}
          selected={`${ID}d1`}
          body={body}
          onSelect={noop}
          onRestore={noop}
          onBack={noop}
          label={(t) => t}
          who={(id) => `Person ${id}`}
        />,
      ),
    );
    expect(page).toContain('Version 3, read only');
    expect(page).toContain('This replaces the current draft');
    expect(page).toContain('Person u1');
    expect(page).toContain('Old words.');
  });
  const medium = (n: number, alt: string, count = 0): MediaRow => ({
    uploadId: `${ID}e${n}`,
    alt,
    decorative: false,
    title: `photo-${n}.png`,
    type: 'image/png',
    status: 'waiting',
    size: null,
    createdAt: '2026-12-09T09:05:00Z',
    usedBy: { count, records: [] },
  });
  it('shows the library with missing alt text and where each is used', () => {
    const media = [medium(1, 'A screen', 2), medium(2, '')];
    const page = words(
      html(
        <MediaView
          media={media}
          search=""
          onSearch={noop}
          missingOnly={false}
          onMissingOnly={noop}
          onUpload={noop}
          onOpen={noop}
        />,
      ),
    );
    expect(page).toContain('Used by 2 pages');
    expect(page).toContain('Add alt text');
    expect(shown(media, '', true).map((m) => m.title)).toEqual(['photo-2.png']);
    expect(shown(media, 'screen', false).map((m) => m.title)).toEqual(['photo-1.png']);
    expect(
      words(
        html(
          <MediaView
            media={[]}
            search=""
            onSearch={noop}
            missingOnly={false}
            onMissingOnly={noop}
            onUpload={noop}
            onOpen={noop}
          />,
        ),
      ),
    ).toContain('No media yet.');
  });
});
