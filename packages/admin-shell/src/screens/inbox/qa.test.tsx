// Set review with the QA report (the `generation` feature): the summary and its banners, each
// item's result on its panel, sending one item back, the set waiting while an item regenerates,
// approving with a flagged item, and provenance opened from an item. English, Spanish and en-XA.
import { createI18n, formatDateTime } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import {
  sets,
  item as tipItem,
  kinds as tipKinds,
  names as tipNames,
} from '../../test/content.tsx';
import { plainEnglish } from '../../test/helpers.tsx';
import { ME, reviewItem, row, set } from '../../test/inbox.tsx';
import type { ItemQa } from '../content/generation-types.ts';
import { ContentItemProvenance } from '../content/scenes.tsx';
import { SendBackSheet } from './SendBackSheet.tsx';
import { SetReviewView, type SetReviewViewProps } from './SetReviewView.tsx';
import { SetReviewApproving, SetReviewSendingBackItem } from './scenes.tsx';
import type { ReviewVersion } from './types.ts';

const noop = () => undefined;
const names = { [ME]: 'Olivia Owner' };

function renderIn(ui: ReactElement, locale = 'en') {
  const translator = createI18n({
    catalogs: [adminCatalog, { en: { 'tips.kind': 'Tip' } }],
    pseudo: true,
    locale,
  });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
}

const flagged: ItemQa = {
  result: 'flagged',
  attempts: 3,
  checks: [{ code: 'length' }, { code: 'no_links', reason: 'links to a page' }],
  reasons: [
    { attempt: 1, text: 'says notes sync offline' },
    { attempt: 2, text: 'still says so' },
  ],
  costMicro: 18_000,
};
const passed: ItemQa = {
  result: 'regenerated',
  attempts: 2,
  checks: [{ code: 'length' }],
  reasons: [{ attempt: 1, text: 'too long' }],
  costMicro: 9_000,
};
const [welcome, daily] = set.versions as [ReviewVersion['row'], ReviewVersion['row']];
const versions: ReviewVersion[] = [
  { row: welcome, content: { text: 'Welcome back' }, qa: passed },
  { row: daily, content: { text: 'Un consejo' }, qa: flagged },
];
const report = { runId: 'run-1', runDisplayId: 'GR-0001', costMicro: 27_000 };

const view = (props: Partial<SetReviewViewProps> = {}) => (
  <SetReviewView
    item={row(reviewItem)}
    set={set}
    versions={versions}
    kinds={{ tip: { label: 'tips.kind' } }}
    meId={ME}
    names={names}
    report={report}
    onBack={noop}
    onAssign={noop}
    onRemove={noop}
    onSendBack={noop}
    onSendBackItem={noop}
    onOpenRun={noop}
    onPublish={noop}
    onRollBack={noop}
    {...props}
  />
);

const panel = (title: string) =>
  screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;

/** What the scenes show as written, in every language. */
const data = [
  'Flow tips',
  'CS-0001',
  'IN-REV01',
  'GR-0001',
  'welcome',
  'daily',
  'length',
  'no_links',
  'says notes sync offline',
  'still says so',
  'too long',
  'Olivia Owner',
  'Welcome back',
  'Un consejo',
  'English',
  'Spanish',
  '"text":',
  'US$',
  '$',
  formatDateTime('en-XA', set.createdAt),
];

describe('the QA report in set review', () => {
  it('sums the items up, names the flagged ones, and opens the run', () => {
    const onOpenRun = vi.fn();
    renderIn(view({ onOpenRun }));
    const banner = screen.getByRole('alert');
    expect(within(banner).getByText('1 item flagged by AI QA')).toBeTruthy();
    expect(within(banner).getByText(/Read why daily failed/)).toBeTruthy();
    const summary = screen.getByRole('region', { name: 'QA report · run GR-0001' });
    expect(within(summary).getByText('Regenerated')).toBeTruthy();
    fireEvent.click(within(summary).getByRole('button', { name: 'Open the run' }));
    expect(onOpenRun).toHaveBeenCalledWith('run-1');
    expect(screen.getByText('2 items go live together, 1 flagged.')).toBeTruthy();
  });

  it('shows each item’s result, tries, checks and reasons on its panel', () => {
    renderIn(view());
    const item = panel('Tip · daily');
    expect(within(item).getByText('Flagged')).toBeTruthy();
    expect(within(item).getByText('3 tries of 3')).toBeTruthy();
    expect(within(item).getByText('says notes sync offline')).toBeTruthy();
    expect(within(panel('Tip · welcome')).getByText('2 tries of 3')).toBeTruthy();
  });

  it('sends one item back from its panel', () => {
    const onSendBackItem = vi.fn();
    renderIn(view({ onSendBackItem }));
    fireEvent.click(screen.getByRole('button', { name: 'Send daily back to regenerate' }));
    expect(onSendBackItem).toHaveBeenCalledWith(daily);
  });

  it('waits while an item regenerates: says so, and approving waits too', () => {
    const working = versions.map((v) =>
      v.row.key === 'daily'
        ? { ...v, qa: { ...flagged, result: 'working' as const, note: 'Shorter' } }
        : v,
    );
    renderIn(view({ versions: working }));
    expect(screen.getByText('Regenerating')).toBeTruthy();
    expect(screen.getByText(/daily is regenerating with your note/)).toBeTruthy();
    expect(screen.getByText('Regenerating with your note: “Shorter”')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Approve and publish' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.queryByRole('button', { name: 'Send daily back to regenerate' })).toBeNull();
  });

  it('a set without a report shows none, and offers no item its own send back', () => {
    renderIn(view({ report: undefined, versions: versions.map(({ qa: _qa, ...v }) => v) }));
    expect(screen.queryByRole('region', { name: /QA report/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /back to regenerate/ })).toBeNull();
    expect(screen.getByText('2 items go live together.')).toBeTruthy();
  });

  it('the note sheet for one item says it regenerates, and sends the note', () => {
    const onSubmit = vi.fn();
    renderIn(<SendBackSheet item="daily" onCancel={noop} onSubmit={onSubmit} />);
    const dialog = screen.getByRole('dialog', { name: 'Send “daily” back' });
    expect(within(dialog).getByText(/It regenerates with your note/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Note'), { target: { value: ' Shorter ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(onSubmit).toHaveBeenCalledWith('Shorter');
  });

  it('approving with a flagged item names it, and says the choice is recorded', () => {
    renderIn(<SetReviewApproving {...view().props} />);
    const dialog = screen.getByRole('dialog', { name: 'Approve and publish “Flow tips”' });
    expect(within(dialog).getByText(/Tip “daily” \(Spanish\) was flagged by AI QA/)).toBeTruthy();
    expect(within(dialog).queryByText(/Tip “welcome” \(English\) was flagged/)).toBeNull();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(
      <SetReviewSendingBackItem {...view().props} sendBack="daily" />,
      'es',
    );
    expect(screen.getByRole('dialog', { name: 'Devolver “daily”' })).toBeTruthy();
    expect(screen.getByText('El control de calidad con IA marcó 1 elemento')).toBeTruthy();
    unmount();
    const { container } = renderIn(<SetReviewApproving {...view().props} />, 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
  });
});

describe('provenance from an item', () => {
  it('opens in one click from the version the item shows', () => {
    const onProvenance = vi.fn();
    renderIn(
      <ContentItemProvenance
        item={tipItem}
        kinds={tipKinds}
        content={{ text: 'Hi' }}
        sets={sets}
        languages={[]}
        newLanguages={[]}
        names={tipNames}
        onBack={noop}
        onEdit={noop}
        onCompare={noop}
        onVersion={noop}
        onOpenItem={noop}
        onAddLanguage={noop}
        onProvenance={onProvenance}
        sheet={{
          provenance: {
            key: tipItem.key,
            versionNo: 1,
            createdBy: ME,
            createdAt: set.createdAt,
            editedByHand: false,
            run: null,
            profiles: [],
            qa: null,
            set: null,
            approvedBy: null,
            publishedAt: null,
          },
          names: tipNames,
          onOpenRun: noop,
          onClose: noop,
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Where it came from' }));
    expect(onProvenance).toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: /came from/ })).toBeTruthy();
  });
});
