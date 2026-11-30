// The Inbox views: props in, UI out. Loading, empty, error and full states; filters; assignment;
// set review with the default JSON view and with a product's renderer; the note sheet.
import { createI18n, formatDateTime } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ContentKindRenderProps, ContentKindView } from '../../admin-context.ts';
import { Banner } from '../../components/Banner.tsx';
import { JsonView } from '../../components/JsonView.tsx';
import { Loading } from '../../components/states.tsx';
import { TextArea } from '../../components/TextArea.tsx';
import { adminCatalog } from '../../i18n/index.ts';
import { plainEnglish } from '../../test/helpers.tsx';
import {
  alertItem,
  contents,
  DRAFT,
  FIRST,
  LIVE,
  MAX,
  ME,
  publishedSet,
  resolvedItem,
  reviewItem,
  row,
  SET_ID,
  set,
} from '../../test/inbox.tsx';
import { InboxView } from './InboxView.tsx';
import { ItemView } from './ItemView.tsx';
import { SendBackSheet } from './SendBackSheet.tsx';
import { SetReviewView, type SetReviewViewProps } from './SetReviewView.tsx';
import type { ReviewVersion } from './types.ts';

const noop = () => undefined;
const names = { [ME]: 'Olivia Owner', [MAX]: 'Max Member' };

/** Render in the console's translator, plus a product catalog that names the `tip` kind. */
function renderIn(ui: ReactElement, locale = 'en') {
  const translator = createI18n({
    catalogs: [adminCatalog, { en: { 'tips.kind': 'Tip' } }],
    pseudo: true,
    locale,
  });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
}

const at = <T,>(list: readonly T[], i: number): T => list[i] as T;
const content = (id: string) => contents[id]?.content;

const inboxView = (props: Partial<Parameters<typeof InboxView>[0]> = {}) => (
  <InboxView
    items={[row(reviewItem), row(alertItem)]}
    status="open"
    onStatus={noop}
    kind=""
    kinds={['set_review', 'alert']}
    onKind={noop}
    meId={ME}
    names={names}
    onOpen={noop}
    {...props}
  />
);

describe('InboxView', () => {
  it('lists items by subject, kind, status, assignee and created date; a row opens one', () => {
    const onOpen = vi.fn();
    renderIn(inboxView({ onOpen }));
    const list = screen.getByRole('table', { name: 'Inbox items' });
    const review = within(list).getByText('Flow tips').closest('[role=row]') as HTMLElement;
    expect(within(review).getByText('IN-REV01')).toBeTruthy();
    expect(within(review).getByText('Set review')).toBeTruthy();
    expect(within(review).getByText('Open')).toBeTruthy();
    expect(within(review).getByText('Unassigned')).toBeTruthy();
    expect(within(review).getByText(formatDateTime('en', reviewItem.createdAt))).toBeTruthy();
    expect(within(review).queryByText('High')).toBeNull();

    // A kind the shell has no word for shows as it is; a high priority is flagged.
    const alert = within(list).getByText('Mail queue is slow').closest('[role=row]') as HTMLElement;
    expect(within(alert).getByText('alert')).toBeTruthy();
    expect(within(alert).getByText('High')).toBeTruthy();
    expect(within(alert).getByText('Max Member')).toBeTruthy();
    fireEvent.click(within(alert).getByText('IN-ALR01'));
    expect(onOpen).toHaveBeenCalledWith(alertItem.id);
  });

  it('says who has an item: you, a named operator, or someone it has no name for', () => {
    renderIn(
      inboxView({
        items: [
          row({ ...reviewItem, assigneeId: ME }),
          row({ ...alertItem, assigneeId: '01928c6e-0000-7000-8000-0000000000ff' }),
        ],
      }),
    );
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Someone else')).toBeTruthy();
  });

  it('switches between open and resolved, and filters by kind', () => {
    const onStatus = vi.fn();
    const onKind = vi.fn();
    renderIn(inboxView({ onStatus, onKind }));
    const tabs = screen.getByRole('tablist', { name: 'Items by status' });
    expect(within(tabs).getByRole('tab', { name: 'Open' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Resolved' }));
    expect(onStatus).toHaveBeenCalledWith('resolved');

    const kind = screen.getByLabelText('Kind');
    expect(
      within(kind)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['All kinds', 'Set review', 'alert']);
    fireEvent.change(kind, { target: { value: 'set_review' } });
    expect(onKind).toHaveBeenCalledWith('set_review');
  });

  it('says plainly when nothing is waiting, nothing is resolved, or a filter finds nothing', () => {
    const { unmount } = renderIn(inboxView({ items: [] }));
    expect(screen.getByText('Nothing waiting')).toBeTruthy();
    unmount();
    const resolved = renderIn(inboxView({ items: [], status: 'resolved' }));
    expect(screen.getByText('Nothing has been resolved yet.')).toBeTruthy();
    resolved.unmount();
    renderIn(inboxView({ items: [], kind: 'alert' }));
    expect(screen.getByText('No item matches.')).toBeTruthy();
  });

  it('shows loading and error in place of the list, under the filters', () => {
    const { unmount } = renderIn(inboxView({ state: <Loading /> }));
    expect(screen.getByRole('status').textContent).toContain('Loading');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('tablist')).toBeTruthy();
    unmount();
    renderIn(inboxView({ state: <Banner tone="error">Nope</Banner> }));
    expect(screen.getByRole('alert').textContent).toBe('Nope');
  });

  it('offers more only when there is more', () => {
    const onMore = vi.fn();
    const { unmount } = renderIn(inboxView({ onMore }));
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    unmount();
    renderIn(inboxView({ onMore, hasMore: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(onMore).toHaveBeenCalled();
  });
});

const itemView = (props: Partial<Parameters<typeof ItemView>[0]> = {}) => (
  <ItemView item={alertItem} meId={ME} names={names} onBack={noop} onAssign={noop} {...props} />
);

describe('ItemView (an item with no screen of its own)', () => {
  it('shows its facts and the detail its module wrote', () => {
    renderIn(itemView());
    expect(screen.getByRole('heading', { level: 1, name: 'Mail queue is slow' })).toBeTruthy();
    expect(screen.getByText('IN-ALR01')).toBeTruthy();
    expect(screen.getByText('alert')).toBeTruthy();
    expect(screen.getByText('High')).toBeTruthy();
    expect(screen.getByText('alert:mail')).toBeTruthy();
    const detail = screen.getByRole('region', { name: 'Details' });
    expect(detail.textContent).toContain('"queue": "mail"');
    expect(detail.textContent).toContain('"waiting": 42');
  });

  it('says how a resolved item ended, and offers nobody to assign', () => {
    renderIn(itemView({ item: resolvedItem }));
    expect(
      screen.getByText(`${formatDateTime('en', resolvedItem.resolvedAt as string)} (published)`),
    ).toBeTruthy();
    // The status badge, and the row that says when and how.
    expect(screen.getAllByText('Resolved')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Assign to me' })).toBeNull();
    expect(screen.queryByText(/Assigned to:/)).toBeNull();
  });

  it('assigns: to you when it is nobody’s or someone else’s, to nobody when it has someone', () => {
    const onAssign = vi.fn();
    const { unmount } = renderIn(itemView({ item: reviewItem, onAssign }));
    expect(screen.getByText('Assigned to: Unassigned')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Unassign' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Assign to me' }));
    expect(onAssign).toHaveBeenLastCalledWith(ME);
    unmount();

    // Someone else has it: take it over, or let it go.
    const other = renderIn(itemView({ onAssign }));
    expect(screen.getByText('Assigned to: Max Member')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unassign' }));
    expect(onAssign).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByRole('button', { name: 'Assign to me' }));
    expect(onAssign).toHaveBeenLastCalledWith(ME);
    other.unmount();

    // You have it: only let it go.
    renderIn(itemView({ item: { ...reviewItem, assigneeId: ME }, onAssign }));
    expect(screen.getByText('Assigned to: You')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Assign to me' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Unassign' }));
    expect(onAssign).toHaveBeenLastCalledWith(null);
  });

  it('goes back to the list', () => {
    const onBack = vi.fn();
    renderIn(itemView({ onBack }));
    fireEvent.click(screen.getByRole('button', { name: 'All items' }));
    expect(onBack).toHaveBeenCalled();
  });
});

const reviewVersions: ReviewVersion[] = [
  {
    row: at(set.versions, 0),
    content: content(DRAFT),
    live: { id: LIVE, versionNo: 2, state: 'published', setId: null, content: content(LIVE) },
  },
  { row: at(set.versions, 1), content: content(FIRST) },
];

const reviewView = (props: Partial<SetReviewViewProps> = {}) => (
  <SetReviewView
    item={row(reviewItem)}
    set={set}
    versions={reviewVersions}
    kinds={{ tip: { label: 'tips.kind' } }}
    meId={ME}
    names={names}
    onBack={noop}
    onAssign={noop}
    onRemove={noop}
    onSendBack={noop}
    onPublish={noop}
    onRollBack={noop}
    {...props}
  />
);

const panel = (title: string) =>
  screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;

describe('SetReviewView', () => {
  it('shows the set: title, kind, state and size', () => {
    renderIn(reviewView());
    expect(screen.getByRole('heading', { level: 1, name: 'Flow tips' })).toBeTruthy();
    expect(screen.getByText('CS-0001')).toBeTruthy();
    expect(screen.getByText('Tip')).toBeTruthy();
    expect(screen.getByText('In review')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText(`${formatDateTime('en', set.createdAt)} by Olivia Owner`)).toBeTruthy();
    // A note from an earlier send-back is shown with the facts.
    expect(screen.queryByText('Reviewer’s note')).toBeNull();
  });

  it('shows each version as JSON by default, the live one beside it when there is one', () => {
    renderIn(reviewView());
    const welcome = panel('Tip · welcome');
    expect(within(welcome).getByText(/English · Version 3/)).toBeTruthy();
    expect(within(welcome).getByText('Edited by hand')).toBeTruthy();
    expect(within(welcome).getByText('Live now (version 2)')).toBeTruthy();
    expect(within(welcome).getByText('In this set (version 3)')).toBeTruthy();
    expect(
      within(welcome).getByRole('region', { name: 'Content of welcome, version 2' }).textContent,
    ).toContain('"text": "Welcome to your flow"');
    expect(
      within(welcome).getByRole('region', { name: 'Content of welcome, version 3' }).textContent,
    ).toContain('"text": "Welcome back to your flow"');

    // A first version has nothing live to compare with.
    const daily = panel('Tip · daily');
    expect(within(daily).getByText(/Spanish · Version 1/)).toBeTruthy();
    expect(within(daily).getByText('New: nothing is live for this item yet')).toBeTruthy();
    expect(within(daily).queryByText('Edited by hand')).toBeNull();
    expect(within(daily).queryByText(/Live now/)).toBeNull();
    expect(within(daily).getByRole('region').textContent).toContain('Un consejo para hoy');
  });

  it('shows a version with the product’s renderer for its kind, in place of JSON', () => {
    const seen = vi.fn();
    const Tip = (props: ContentKindRenderProps) => {
      seen(props);
      return <p>Tip card: {(props.content as { text: string }).text}</p>;
    };
    const kinds: Record<string, ContentKindView> = { tip: { label: 'tips.kind', Render: Tip } };
    renderIn(reviewView({ kinds }));
    const welcome = panel('Tip · welcome');
    expect(within(welcome).getByText('Tip card: Welcome to your flow')).toBeTruthy();
    expect(within(welcome).getByText('Tip card: Welcome back to your flow')).toBeTruthy();
    expect(within(welcome).queryByRole('region')).toBeNull();
    expect(screen.getByText('Tip card: Un consejo para hoy')).toBeTruthy();
    // Each with its item and version: the draft's set is what the preview shows.
    const item = { key: 'welcome', locale: 'en' };
    expect(seen).toHaveBeenCalledWith({
      content: content(LIVE),
      item,
      version: { id: LIVE, versionNo: 2, state: 'published', setId: null },
    });
    expect(seen).toHaveBeenCalledWith({
      content: content(DRAFT),
      item,
      version: { id: DRAFT, versionNo: 3, state: 'draft', setId: SET_ID },
    });
  });

  it('shows a kind the product did not register by its name, as JSON', () => {
    renderIn(reviewView({ kinds: {} }));
    expect(panel('tip · welcome')).toBeTruthy();
    expect(screen.getByText('tip', { selector: 'dd' })).toBeTruthy();
  });

  it('removes one item, sends back, and approves, each by its button', () => {
    const onRemove = vi.fn();
    const onSendBack = vi.fn();
    const onPublish = vi.fn();
    renderIn(reviewView({ onRemove, onSendBack, onPublish }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove daily from the set' }));
    expect(onRemove).toHaveBeenCalledWith(at(set.versions, 1));
    expect(screen.getByRole('button', { name: 'Remove welcome from the set' })).toBeTruthy();
    expect(screen.getByText('2 items go live together.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send back' }));
    expect(onSendBack).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Approve and publish' }));
    expect(onPublish).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Roll back' })).toBeNull();
  });

  it('can’t approve what has not been seen: a version still loading, or an empty set', () => {
    const { unmount } = renderIn(
      reviewView({
        versions: [at(reviewVersions, 0), { row: at(set.versions, 1), state: <Loading /> }],
      }),
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve and publish' })).toHaveProperty(
      'disabled',
      true,
    );
    unmount();
    renderIn(reviewView({ set: { ...set, versions: [] }, versions: [] }));
    expect(screen.getByText('This set has no items')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve and publish' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('shows an error in place of one version, and keeps the others', () => {
    renderIn(
      reviewView({
        versions: [
          { row: at(set.versions, 0), state: <Banner tone="error">No content</Banner> },
          at(reviewVersions, 1),
        ],
      }),
    );
    expect(within(panel('Tip · welcome')).getByRole('alert').textContent).toBe('No content');
    expect(within(panel('Tip · daily')).getByRole('region')).toBeTruthy();
  });

  it('leaves a slot for the embedded preview, empty until something fills it', () => {
    const { unmount } = renderIn(reviewView());
    expect(screen.queryByRole('complementary')).toBeNull();
    unmount();
    renderIn(reviewView({ preview: <p>The app, as people see it</p> }));
    expect(
      within(screen.getByRole('complementary')).getByText('The app, as people see it'),
    ).toBeTruthy();
  });

  it('a set that was sent back is not waiting: no buttons, and it says why', () => {
    renderIn(reviewView({ set: { ...set, state: 'drafting', note: 'Shorten the welcome' } }));
    expect(screen.getByText('Not waiting for review')).toBeTruthy();
    expect(screen.getByText('Reviewer’s note')).toBeTruthy();
    expect(screen.getByText('Shorten the welcome')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve and publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send back' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  });

  it('a published set rolls back, while it is the live one', () => {
    const onRollBack = vi.fn();
    const published = {
      set: publishedSet,
      versions: reviewVersions.map((v, i) => ({
        row: at(publishedSet.versions, i),
        content: v.content,
      })),
      onRollBack,
    };
    const { unmount } = renderIn(reviewView(published));
    expect(
      screen.getByText(
        'Everything in this set is live. You can roll it back while nothing newer has gone live.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(`Live since ${formatDateTime('en', publishedSet.publishedAt as string)}.`),
    ).toBeTruthy();
    expect(
      screen.getByText(
        `${formatDateTime('en', publishedSet.publishedAt as string)}, approved by Olivia Owner`,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve and publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    // Live now, so there is nothing to compare with.
    expect(within(panel('Tip · welcome')).getByText('Live now')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Roll back' }));
    expect(onRollBack).toHaveBeenCalled();
    unmount();

    // Something newer has gone live: it can't be rolled back, and the page says so.
    const newer = {
      ...publishedSet,
      versions: publishedSet.versions.map((v) => ({ ...v, liveVersionId: LIVE })),
    };
    renderIn(reviewView({ ...published, set: newer }));
    expect(
      screen.getByText('Something newer has gone live since, so this set can’t be rolled back.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Roll back' })).toBeNull();
  });

  it('a rolled-back set says nothing is live from it', () => {
    renderIn(reviewView({ set: { ...set, state: 'rolled_back' } }));
    expect(screen.getByText('Rolled back', { selector: 'strong' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Roll back' })).toBeNull();
  });

  it('assigns the review item like any other', () => {
    const onAssign = vi.fn();
    renderIn(reviewView({ onAssign }));
    fireEvent.click(screen.getByRole('button', { name: 'Assign to me' }));
    expect(onAssign).toHaveBeenCalledWith(ME);
  });
});

describe('SendBackSheet', () => {
  it('needs a note, then sends it trimmed', () => {
    const onSubmit = vi.fn();
    renderIn(<SendBackSheet onCancel={noop} onSubmit={onSubmit} />);
    expect(screen.getByRole('dialog', { name: 'Send back for changes' })).toBeTruthy();
    const next = screen.getByRole('button', { name: 'Continue' });
    expect(next).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: '   ' } });
    expect(next).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: ' Shorten the welcome ' } });
    fireEvent.click(next);
    expect(onSubmit).toHaveBeenCalledWith('Shorten the welcome');
  });

  it('limits the note to what the server accepts, and cancels', () => {
    const onCancel = vi.fn();
    renderIn(<SendBackSheet onCancel={onCancel} onSubmit={noop} />);
    expect(screen.getByLabelText('Note').getAttribute('maxlength')).toBe('2000');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('JsonView and TextArea', () => {
  it('JsonView indents any value, always left to right', () => {
    renderIn(<JsonView value={{ a: [1, { b: 'two' }] }} label="Example" />);
    const block = screen.getByRole('region', { name: 'Example' });
    expect(block.textContent).toBe('{\n  "a": [\n    1,\n    {\n      "b": "two"\n    }\n  ]\n}');
    expect((block.firstElementChild as HTMLElement).style.direction).toBe('ltr');
  });

  it('JsonView shows nothing for no value', () => {
    renderIn(<JsonView value={undefined} label="Empty" />);
    expect(screen.getByRole('region', { name: 'Empty' }).textContent).toBe('');
  });

  it('TextArea is labeled, changes, and shows help or an error', () => {
    const onChange = vi.fn();
    const { unmount } = renderIn(
      <TextArea label="Note" value="hi" onChange={onChange} help="Plain words" />,
    );
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'hello' } });
    expect(onChange).toHaveBeenCalledWith('hello');
    expect(screen.getByText('Plain words')).toBeTruthy();
    expect(screen.getByLabelText('Note').getAttribute('aria-describedby')).not.toBeNull();
    unmount();
    renderIn(<TextArea label="Note" error="Too short" />);
    expect(screen.getByLabelText('Note').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('Inbox views in other languages', () => {
  const everything = (
    <>
      {inboxView()}
      {itemView()}
      {reviewView()}
      <SendBackSheet onCancel={noop} onSubmit={noop} />
    </>
  );

  it('speaks Spanish', () => {
    renderIn(everything, 'es');
    expect(screen.getByRole('table', { name: 'Elementos de la bandeja' })).toBeTruthy();
    expect(screen.getByRole('tablist', { name: 'Elementos por estado' })).toBeTruthy();
    expect(screen.getAllByText('Revisión de conjunto').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sin asignar').length).toBeGreaterThan(0);
    expect(screen.getByText('En revisión')).toBeTruthy();
    expect(screen.getByText('En vivo ahora (versión 2)')).toBeTruthy();
    expect(screen.getByText('Nuevo: este elemento todavía no tiene nada en vivo')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Aprobar y publicar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Devolver' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Devolver para que se cambie' })).toBeTruthy();
    expect(screen.getByText('2 elementos salen en vivo a la vez.')).toBeTruthy();
  });

  it('en-XA leaves no plain English: every label, heading and button went through t()', () => {
    const data = [
      'IN-REV01',
      'IN-ALR01',
      'CS-0001',
      'Flow tips',
      'Mail queue is slow',
      'alert',
      'alert:mail',
      'Max Member',
      'Olivia Owner',
      'tip',
      'welcome',
      'daily',
      'queue',
      'mail',
      'waiting',
      'text',
      'Welcome to your flow',
      'Welcome back to your flow',
      'Un consejo para hoy',
      // Language names come from Intl, which has no pseudo-language of its own.
      'English',
      'Spanish',
      ...[reviewItem, alertItem, set].map((x) => formatDateTime('en-XA', x.createdAt)),
    ];
    const { container } = renderIn(everything, 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
    // The pseudo-language lengthens text; the labels are still there to be read.
    expect(screen.getAllByRole('button').length).toBeGreaterThan(5);
  });

  it('ar-XB mirrors: the views use logical start and end only', () => {
    const { container } = renderIn(everything, 'ar-XB');
    expect(container.innerHTML).not.toMatch(
      /(margin|padding|border)-(left|right)|text-align: ?(left|right)|(?:^|[ ;"])(left|right):/,
    );
  });
});
