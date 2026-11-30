// The Content set views: props in, UI out. The list by state and kind; a new set; one set in each
// state with the action it allows; adding drafts; the confirms' words.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  drafting,
  drafts,
  EN,
  kinds,
  live,
  names,
  noop,
  renderIn,
  setRows,
} from '../../test/content.tsx';
import { AddDraftsSheet } from './AddDraftsSheet.tsx';
import { ContentSetsView } from './ContentSetsView.tsx';
import { ContentSetView } from './ContentSetView.tsx';
import { NewSetSheet } from './NewSetSheet.tsx';
import { ContentSetAsking } from './scenes.tsx';

const listView = (props: Partial<Parameters<typeof ContentSetsView>[0]> = {}) => (
  <ContentSetsView
    sets={setRows}
    kinds={kinds}
    show="all"
    onShow={noop}
    kind=""
    onKind={noop}
    onOpen={noop}
    onNew={noop}
    {...props}
  />
);

describe('ContentSetsView', () => {
  it('lists sets with their kind, language, state and size; a row opens one', () => {
    const onOpen = vi.fn();
    renderIn(listView({ onOpen }));
    const list = screen.getByRole('table', { name: 'Content sets' });
    const october = within(list).getByText('Tips · October').closest('[role=row]') as HTMLElement;
    expect(within(october).getByText('CS-0100')).toBeTruthy();
    expect(within(october).getByText('Tip')).toBeTruthy();
    expect(within(october).getByText('Any language')).toBeTruthy();
    expect(within(october).getByText('Drafting')).toBeTruthy();
    expect(within(october).getByText('2')).toBeTruthy();
    const spanish = within(list).getByText('Tips · Spanish').closest('[role=row]') as HTMLElement;
    expect(within(spanish).getByText('Spanish')).toBeTruthy();
    expect(within(spanish).getByText('In review')).toBeTruthy();
    fireEvent.click(spanish);
    expect(onOpen).toHaveBeenCalledWith(setRows[1]?.id);
  });

  it('filters by state and kind; New set is the one primary action', () => {
    const onShow = vi.fn();
    const onNew = vi.fn();
    renderIn(listView({ onShow, onNew }));
    const tabs = screen.getByRole('tablist', { name: 'Sets by state' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['All', 'Drafting', 'Being checked', 'In review', 'Published', 'Rolled back']);
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Rolled back' }));
    expect(onShow).toHaveBeenCalledWith('rolled_back');
    fireEvent.click(screen.getByRole('button', { name: 'New set' }));
    expect(onNew).toHaveBeenCalled();
  });

  it('says plainly when there are no sets, or none match', () => {
    const { unmount } = renderIn(listView({ sets: [] }));
    expect(
      screen.getByText('No sets yet. Start one to review and publish drafts together.'),
    ).toBeTruthy();
    unmount();
    renderIn(listView({ sets: [], show: 'published' }));
    expect(screen.getByText('No set matches.')).toBeTruthy();
  });
});

describe('NewSetSheet', () => {
  it('needs a title; the language is only for a translation set', () => {
    const onSubmit = vi.fn();
    renderIn(
      <NewSetSheet kinds={kinds} locales={['en', 'es']} onCancel={noop} onSubmit={onSubmit} />,
    );
    expect(screen.getByRole('dialog', { name: 'New set' })).toBeTruthy();
    const next = screen.getByRole('button', { name: 'Continue' });
    expect(next).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: ' Tips · November ' } });
    fireEvent.click(next);
    expect(onSubmit).toHaveBeenLastCalledWith({ title: 'Tips · November', kind: 'tip' });
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'es' } });
    fireEvent.click(next);
    expect(onSubmit).toHaveBeenLastCalledWith({
      title: 'Tips · November',
      kind: 'tip',
      locale: 'es',
    });
    expect(screen.getByLabelText('Title').getAttribute('maxlength')).toBe('120');
  });
});

const setView = (props: Partial<Parameters<typeof ContentSetView>[0]> = {}) => (
  <ContentSetView
    set={drafting}
    kinds={kinds}
    names={names}
    onBack={noop}
    onOpenItem={noop}
    onAddDrafts={noop}
    onRemove={noop}
    onSubmit={noop}
    onRollBack={noop}
    onOpenReview={noop}
    {...props}
  />
);

describe('ContentSetView', () => {
  it('while drafting: lists its drafts, adds more, removes one, and submits for review', () => {
    const onAddDrafts = vi.fn();
    const onRemove = vi.fn();
    const onSubmit = vi.fn();
    const onOpenItem = vi.fn();
    renderIn(setView({ onAddDrafts, onRemove, onSubmit, onOpenItem }));
    const list = screen.getByRole('table', { name: 'Drafts in this set' });
    const welcome = within(list).getByText('Tip · welcome').closest('[role=row]') as HTMLElement;
    expect(within(welcome).getByText('Replaces what is live')).toBeTruthy();
    expect(within(welcome).getByText('Edited by hand')).toBeTruthy();
    const daily = within(list).getByText('Tip · daily').closest('[role=row]') as HTMLElement;
    expect(within(daily).getByText('New: nothing is live yet')).toBeTruthy();
    // Remove takes the draft out without opening its item.
    fireEvent.click(within(welcome).getByRole('button', { name: 'Remove welcome from the set' }));
    expect(onRemove).toHaveBeenCalledWith(drafting.versions[1]);
    expect(onOpenItem).not.toHaveBeenCalled();
    fireEvent.click(welcome);
    expect(onOpenItem).toHaveBeenCalledWith(EN);
    expect(screen.getByText('2 drafts.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add drafts' }));
    expect(onAddDrafts).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    expect(onSubmit).toHaveBeenCalled();
  });

  it('an empty set can’t be submitted; a sent-back set says what to do', () => {
    const { unmount } = renderIn(setView({ set: { ...drafting, versions: [] } }));
    expect(screen.getByText('No drafts in this set yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit for review' })).toHaveProperty(
      'disabled',
      true,
    );
    unmount();
    renderIn(setView({ set: { ...drafting, note: 'Shorter, please.' } }));
    expect(screen.getByText('Shorter, please.')).toBeTruthy();
    expect(
      screen.getByText('Sent back: change the drafts, then submit the set again.'),
    ).toBeTruthy();
  });

  it('in review: points to the Inbox, and nothing can change here', () => {
    const onOpenReview = vi.fn();
    renderIn(setView({ set: { ...drafting, state: 'in_review' }, onOpenReview }));
    expect(screen.getByText('Waiting for review')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open the review' }));
    expect(onOpenReview).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Submit for review' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  });

  it('live: rolls back while every version is still live; not once something newer is', () => {
    const onRollBack = vi.fn();
    const { unmount } = renderIn(setView({ set: live, onRollBack }));
    expect(
      screen.getByText(`Live since ${formatDateTime('en', live.publishedAt as string)}.`),
    ).toBeTruthy();
    expect(screen.getAllByText('Live now')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Roll back' }));
    expect(onRollBack).toHaveBeenCalled();
    unmount();
    const newer = { ...live, versions: live.versions.map((v) => ({ ...v, liveVersionId: EN })) };
    renderIn(setView({ set: newer }));
    expect(
      screen.getByText('Something newer has gone live since, so this set can’t be rolled back.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Roll back' })).toBeNull();
  });

  it('rolled back: says nothing from it is live, and offers nothing', () => {
    renderIn(setView({ set: { ...live, state: 'rolled_back' } }));
    expect(screen.getByText('Rolled back', { selector: 'strong' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Roll back' })).toBeNull();
  });
});

describe('AddDraftsSheet', () => {
  it('switches drafts on to add them; Continue waits for one', () => {
    const onSubmit = vi.fn();
    renderIn(
      <AddDraftsSheet
        title="Tips · October"
        drafts={drafts}
        kinds={kinds}
        onCancel={noop}
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Add drafts to “Tips · October”' })).toBeTruthy();
    expect(screen.getByText('English · version 2 · edited by hand')).toBeTruthy();
    const next = screen.getByRole('button', { name: 'Continue' });
    expect(next).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('switch', { name: 'Add Tip · search (Spanish)' }));
    fireEvent.click(next);
    expect(onSubmit).toHaveBeenCalledWith([drafts[1]]);
  });

  it('says when every draft is already in a set', () => {
    renderIn(
      <AddDraftsSheet title="T" drafts={[]} kinds={kinds} onCancel={noop} onSubmit={noop} />,
    );
    expect(
      screen.getByText('Every draft is already in a set. Edit an item to start a new draft.'),
    ).toBeTruthy();
  });
});

describe('The confirms', () => {
  it('submitting says what goes to review and that a review opens in the Inbox', () => {
    renderIn(<ContentSetAsking {...setViewProps()} ask="submit" />);
    const dialog = screen.getByRole('dialog', { name: 'Submit “Tips · October” for review' });
    expect(within(dialog).getByText('2 drafts go to review.')).toBeTruthy();
    expect(within(dialog).getByText(/A review opens in the Inbox/)).toBeTruthy();
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();
  });

  it('rolling back says what set review says', () => {
    renderIn(<ContentSetAsking {...setViewProps(live)} ask="rollBack" />);
    const dialog = screen.getByRole('dialog', { name: 'Roll back “Tips · October”' });
    expect(within(dialog).getByText('2 items go back to what was live before.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Roll back' })).toBeTruthy();
  });
});

function setViewProps(set = drafting) {
  return {
    set,
    kinds,
    names,
    onBack: noop,
    onOpenItem: noop,
    onAddDrafts: noop,
    onRemove: noop,
    onSubmit: noop,
    onRollBack: noop,
    onOpenReview: noop,
  };
}
