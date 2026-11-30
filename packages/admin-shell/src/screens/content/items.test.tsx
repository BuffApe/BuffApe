// The Content item views: props in, UI out. The list with its filters and outdated badges; an
// item's draft, languages and history; compare; edit; add a language.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ContentKindRenderProps } from '../../admin-context.ts';
import { Loading } from '../../components/states.tsx';
import {
  EN,
  ES,
  item,
  kinds,
  names,
  noop,
  OLD_SET,
  october,
  renderIn,
  rows,
  SET_ID,
  sets,
  V1,
  V2,
  V3,
  variant,
} from '../../test/content.tsx';
import { AddLanguageSheet } from './AddLanguageSheet.tsx';
import { ContentCompareView } from './ContentCompareView.tsx';
import { ContentEditView } from './ContentEditView.tsx';
import { ContentItemsView } from './ContentItemsView.tsx';
import { ContentItemView, shownVersion } from './ContentItemView.tsx';

const listView = (props: Partial<Parameters<typeof ContentItemsView>[0]> = {}) => (
  <ContentItemsView
    items={rows}
    kinds={kinds}
    locales={['en', 'es']}
    kind=""
    locale=""
    query=""
    onKind={noop}
    onLocale={noop}
    onSearch={noop}
    onOpen={noop}
    {...props}
  />
);

describe('ContentItemsView', () => {
  it('lists each item by key, kind, language, live and draft; outdated variants are marked', () => {
    const onOpen = vi.fn();
    renderIn(listView({ onOpen }));
    const list = screen.getByRole('table', { name: 'Content items' });
    const [es, en] = within(list)
      .getAllByText('welcome')
      .map((el) => el.closest('[role=row]'));
    const spanish = within(es as HTMLElement);
    expect(spanish.getByText('Spanish')).toBeTruthy();
    expect(spanish.getByText('Translation')).toBeTruthy();
    expect(spanish.getByText('Outdated')).toBeTruthy();
    expect(spanish.getByText('Live')).toBeTruthy();
    expect(spanish.queryByText('Draft')).toBeNull();
    const english = within(en as HTMLElement);
    expect(english.getByText('Tip')).toBeTruthy();
    expect(english.queryByText('Outdated')).toBeNull();
    expect(english.getByText('Draft')).toBeTruthy();
    fireEvent.click(english.getByText('English'));
    expect(onOpen).toHaveBeenCalledWith(EN);
  });

  it('filters by kind and language, and searches keys', () => {
    const onKind = vi.fn();
    const onLocale = vi.fn();
    const onSearch = vi.fn();
    renderIn(listView({ onKind, onLocale, onSearch }));
    const kind = screen.getByLabelText('Kind');
    expect(
      within(kind)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['All kinds', 'Tip']);
    fireEvent.change(kind, { target: { value: 'tip' } });
    expect(onKind).toHaveBeenCalledWith('tip');
    const language = screen.getByLabelText('Language');
    expect(
      within(language)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['All languages', 'English', 'Spanish']);
    fireEvent.change(language, { target: { value: 'es' } });
    expect(onLocale).toHaveBeenCalledWith('es');
    fireEvent.change(screen.getByLabelText('Key'), { target: { value: ' wel ' } });
    fireEvent.submit(screen.getByRole('search', { name: 'Find an item' }));
    expect(onSearch).toHaveBeenCalledWith('wel');
  });

  it('says plainly when there is nothing, or nothing matches; loading replaces the list', () => {
    const empty = renderIn(listView({ items: [] }));
    expect(screen.getByText('No content yet.')).toBeTruthy();
    empty.unmount();
    const filtered = renderIn(listView({ items: [], locale: 'es' }));
    expect(screen.getByText('No item matches.')).toBeTruthy();
    filtered.unmount();
    renderIn(listView({ state: <Loading />, hasMore: true, onMore: noop }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });
});

const itemView = (props: Partial<Parameters<typeof ContentItemView>[0]> = {}) => (
  <ContentItemView
    item={item}
    kinds={kinds}
    content={{ text: 'Welcome back' }}
    sets={sets}
    languages={rows}
    newLanguages={[]}
    names={names}
    onBack={noop}
    onEdit={noop}
    onCompare={noop}
    onVersion={noop}
    onOpenItem={noop}
    onAddLanguage={noop}
    {...props}
  />
);

describe('ContentItemView', () => {
  it('shows the draft first, with its set, its languages and its history', () => {
    const onVersion = vi.fn();
    const onOpenItem = vi.fn();
    renderIn(itemView({ onVersion, onOpenItem }));
    expect(screen.getByRole('heading', { level: 1, name: 'Tip · welcome' })).toBeTruthy();
    expect(screen.getByText('Version 3, in “Tips · October”')).toBeTruthy();
    expect(
      screen.getByText(
        `Version 2, live since ${formatDateTime('en', item.versions[1]?.publishedAt as string)}`,
      ),
    ).toBeTruthy();
    expect(shownVersion(item)?.id).toBe(V3);
    const draft = screen.getByRole('heading', { name: 'Draft · version 3' }).closest('section');
    const json = within(draft as HTMLElement).getByRole('region', {
      name: 'Content of welcome, version 3',
    });
    expect(json.textContent).toContain('"text": "Welcome back"');
    // JSON is data: page translators and the prototype's text check leave it alone.
    expect(json.firstElementChild?.getAttribute('translate')).toBe('no');

    const languages = screen.getByRole('table', { name: 'Languages' });
    const spanish = within(languages).getByText('Spanish').closest('[role=row]') as HTMLElement;
    expect(within(spanish).getByText('Outdated')).toBeTruthy();
    fireEvent.click(spanish);
    expect(onOpenItem).toHaveBeenCalledWith(ES);

    const history = screen.getByRole('table', { name: 'Versions of this item, newest first' });
    expect(within(history).getAllByRole('row')).toHaveLength(4);
    expect(within(history).getByText('Tips · September')).toBeTruthy();
    expect(within(history).getByText('Previous')).toBeTruthy();
    fireEvent.click(within(history).getByText('Version 1'));
    expect(onVersion).toHaveBeenCalledWith(V1);
  });

  it('has one primary action, Edit draft; compares when there is more than one version', () => {
    const onEdit = vi.fn();
    const onCompare = vi.fn();
    const { unmount } = renderIn(itemView({ onEdit, onCompare }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit draft' }));
    expect(onEdit).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Compare versions' }));
    expect(onCompare).toHaveBeenCalled();
    // No other language to add.
    expect(screen.queryByRole('button', { name: 'Add a language' })).toBeNull();
    unmount();
    renderIn(itemView({ item: { ...item, versions: item.versions.slice(0, 1) } }));
    expect(screen.queryByRole('button', { name: 'Compare versions' })).toBeNull();
  });

  it('locks the draft while its set is in review, and says why', () => {
    renderIn(itemView({ sets: { ...sets, [SET_ID]: { ...october, state: 'in_review' } } }));
    expect(screen.getByText('The draft is in review')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit draft' })).toHaveProperty('disabled', true);
  });

  it('marks an outdated translation, shows what is live, and offers no new language', () => {
    renderIn(itemView({ item: variant, content: { text: 'Hola' } }));
    expect(screen.getByText('Outdated', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByText(/The English source has published a newer version/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Live · version 1' })).toBeTruthy();
    expect(
      screen.getByText('There is no draft. Editing starts one from this version.'),
    ).toBeTruthy();
    expect(screen.getByText('Translates').nextSibling?.textContent).toBe('English');
    expect(screen.queryByRole('button', { name: 'Add a language' })).toBeNull();
  });

  it('offers Add a language on a live source with languages left', () => {
    const onAddLanguage = vi.fn();
    renderIn(
      itemView({ languages: rows.filter((r) => r.id === EN), newLanguages: ['es'], onAddLanguage }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add a language' }));
    expect(onAddLanguage).toHaveBeenCalled();
    // One language only: no languages list.
    expect(screen.queryByRole('table', { name: 'Languages' })).toBeNull();
  });

  it('shows content with the kind’s renderer when the product gives one, with the version', () => {
    const seen = vi.fn();
    const Render = (props: ContentKindRenderProps) => {
      seen(props);
      return <p>{(props.content as { text: string }).text}</p>;
    };
    renderIn(itemView({ kinds: { tip: { label: 'tips.kind', Render } } }));
    expect(screen.getByText('Welcome back').tagName).toBe('P');
    expect(screen.queryByRole('region', { name: /Content of welcome/ })).toBeNull();
    // Enough to point the preview at the draft's set.
    expect(seen).toHaveBeenLastCalledWith({
      content: { text: 'Welcome back' },
      item: { key: 'welcome', locale: 'en' },
      version: { id: V3, versionNo: 3, state: 'draft', setId: SET_ID },
    });
  });
});

describe('ContentCompareView', () => {
  const compare = (props: Partial<Parameters<typeof ContentCompareView>[0]> = {}) => (
    <ContentCompareView
      item={item}
      kinds={kinds}
      start={{ versionId: V2, content: { text: 'Welcome' } }}
      end={{ versionId: V3, content: { text: 'Welcome back' } }}
      onStart={noop}
      onEnd={noop}
      onBack={noop}
      {...props}
    />
  );

  it('shows two versions side by side, each picked from the history', () => {
    const onStart = vi.fn();
    renderIn(compare({ onStart }));
    expect(screen.getByText('Tip · welcome in English, two versions side by side.')).toBeTruthy();
    const start = screen.getByLabelText('Version');
    expect((start as HTMLSelectElement).value).toBe(V2);
    expect(
      within(start)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Version 3 · Draft', 'Version 2 · Live', 'Version 1 · Previous']);
    expect((screen.getByLabelText('Compared with') as HTMLSelectElement).value).toBe(V3);
    expect(screen.getByRole('region', { name: 'Content of welcome, version 2' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Content of welcome, version 3' })).toBeTruthy();
    expect(screen.queryByText('These two versions have the same content.')).toBeNull();
    fireEvent.change(start, { target: { value: V1 } });
    expect(onStart).toHaveBeenCalledWith(V1);
  });

  it('says when the two are the same', () => {
    renderIn(compare({ end: { versionId: V3, content: { text: 'Welcome' } } }));
    expect(screen.getByText('These two versions have the same content.')).toBeTruthy();
  });

  it('gives the kind’s renderer each side’s version', () => {
    const seen = vi.fn();
    const Render = (props: ContentKindRenderProps) => {
      seen(props);
      return <p>{(props.content as { text: string }).text}</p>;
    };
    renderIn(compare({ kinds: { tip: { label: 'tips.kind', Render } } }));
    expect(screen.getByText('Welcome back')).toBeTruthy();
    const welcome = { key: 'welcome', locale: 'en' };
    expect(seen).toHaveBeenCalledWith({
      content: { text: 'Welcome' },
      item: welcome,
      version: { id: V2, versionNo: 2, state: 'published', setId: OLD_SET },
    });
    expect(seen).toHaveBeenCalledWith({
      content: { text: 'Welcome back' },
      item: welcome,
      version: { id: V3, versionNo: 3, state: 'draft', setId: SET_ID },
    });
  });
});

describe('ContentEditView', () => {
  const edit = (props: Partial<Parameters<typeof ContentEditView>[0]> = {}) => (
    <ContentEditView
      item={item}
      kinds={kinds}
      from={{ versionNo: 3, state: 'draft' }}
      text={'{\n  "text": "Welcome back"\n}'}
      onText={noop}
      onSave={noop}
      onCancel={noop}
      {...props}
    />
  );

  it('edits the JSON left to right in the mono face, and saves or cancels', () => {
    const onText = vi.fn();
    const onSave = vi.fn();
    const onCancel = vi.fn();
    renderIn(edit({ onText, onSave, onCancel }));
    const field = screen.getByLabelText('Content (JSON)') as HTMLTextAreaElement;
    expect(field.getAttribute('dir')).toBe('ltr');
    expect(field.getAttribute('spellcheck')).toBe('false');
    expect(field.style.fontFamily).toBe('var(--font-mono)');
    expect(screen.getByText('Changes the draft, version 3.')).toBeTruthy();
    fireEvent.change(field, { target: { value: '{}' } });
    expect(onText).toHaveBeenCalledWith('{}');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(onSave).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('starting from what is live says so', () => {
    renderIn(edit({ from: { versionNo: 2, state: 'published' } }));
    expect(screen.getByText('Starts a new draft from what is live, version 2.')).toBeTruthy();
  });

  it('shows why the server refused it, field by field', () => {
    renderIn(
      edit({
        problem: {
          message: 'Some fields need changes.',
          issues: [{ path: 'body/content/text', message: 'Too short' }],
        },
      }),
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('The draft wasn’t saved');
    expect(alert.textContent).toContain('Some fields need changes.');
    expect(within(alert).getByRole('listitem').textContent).toBe('text: Too short');
    expect(screen.getByLabelText('Content (JSON)').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('AddLanguageSheet', () => {
  it('offers the languages left, the first chosen, and sends the choice', () => {
    const onSubmit = vi.fn();
    renderIn(
      <AddLanguageSheet item={item} languages={['es', 'fr']} onCancel={noop} onSubmit={onSubmit} />,
    );
    expect(screen.getByRole('dialog', { name: 'Add a language' })).toBeTruthy();
    expect(screen.getByText(/copied from what is live in English/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'fr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onSubmit).toHaveBeenCalledWith('fr');
  });
});
