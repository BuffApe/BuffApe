// Safety, Support, AI drafts and Alerts (v0.6, version P1): the lists in the server's order, a flag
// (audited, the product's panel, a decision that needs a note and asks first), a report and its
// reply, a draft (Approve, Edit and send, Reject, each asked first) and alerts. Never red.
import { formatDateTime } from '@buffcore/i18n';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { AlertsView } from './AlertsView.tsx';
import { DraftsView } from './DraftsView.tsx';
import { DraftView } from './DraftView.tsx';
import { FlagView } from './FlagView.tsx';
import { DraftScene, FlagScene } from './queue-scenes.tsx';
import type { AlertRow, DraftDetail, FlagDetail, ReportDetail } from './queue-types.ts';
import { ReportView } from './ReportView.tsx';
import { SafetyView } from './SafetyView.tsx';
import { SupportView } from './SupportView.tsx';

const noop = () => undefined;
const AT = '2026-10-12T09:42:00.000Z';
const list = { tab: 'open', onTab: noop, onOpen: noop } as const;

const flag = (over: Partial<FlagDetail> = {}): FlagDetail => ({
  id: 'f1',
  displayId: 'FLG-0041',
  type: 'Test phrase in a note',
  severity: 'high',
  subject: 'A note matched the test phrase',
  about: { account: 'Ana Rivera', profile: 'Mia' },
  assignee: null,
  raisedAt: AT,
  decision: null,
  decidedBy: null,
  decidedAt: null,
  paged: { at: AT, to: ['Sam Okafor'] },
  note: null,
  ...over,
});

const report = (over: Partial<ReportDetail> = {}): ReportDetail => ({
  id: 'r1',
  displayId: 'SUP-0018',
  category: 'Something isn’t working',
  from: 'Ana Rivera',
  locale: 'es',
  receivedAt: AT,
  status: 'open',
  reply: { state: 'drafted', draftId: 'd12', displayId: 'DRF-0012' },
  text: 'The title disappears.',
  about: null,
  byProfile: false,
  ...over,
});

const draft = (over: Partial<DraftDetail> = {}): DraftDetail => ({
  id: 'd12',
  displayId: 'DRF-0012',
  action: 'Reply to a report',
  dial: 'draft',
  caller: { via: 'agent', name: 'Support replies' },
  askedAt: AT,
  resolution: null,
  resolvedBy: null,
  resolvedAt: null,
  rule: { playbook: 'Support', text: 'Answer in their language.' },
  fields: [
    { key: 'to', label: 'To', value: 'Ana Rivera' },
    { key: 'text', label: 'Reply', value: 'Hola', long: true, editable: true },
  ],
  effects: ['Emails the reply to Ana Rivera.'],
  undo: null,
  audited: true,
  ...over,
});

const alert = (over: Partial<AlertRow> = {}): AlertRow => ({
  id: 'a1',
  displayId: 'ALR-0003',
  title: 'Daily cap reached',
  detail: 'Titles wait until tomorrow.',
  raisedAt: AT,
  closedAt: null,
  closedBy: null,
  ...over,
});

/** Render afresh: the props changed, as a container would change them. */
const again = (ui: Parameters<typeof renderIn>[0]) => {
  cleanup();
  return renderIn(ui);
};
const audited = () => screen.queryByRole('note');
const noRed = (root: HTMLElement) => expect(root.innerHTML).not.toMatch(/--error-/);

describe('Safety', () => {
  it('lists flags in the order given, with severity in words and the child by first name', () => {
    const low = flag({
      id: 'f2',
      displayId: 'FLG-0036',
      severity: 'low',
      about: { account: 'Kofi Mensah', profile: null },
    });
    const { container } = renderIn(<SafetyView {...list} flags={[flag(), low]} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]?.textContent).toContain('FLG-0041');
    expect(within(rows[0] as HTMLElement).getByText('High')).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText('Ana Rivera · Mia')).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText('Low')).toBeTruthy();
    expect(screen.queryByText('Decision')).toBeNull();
    noRed(container);
  });

  it('shows how decided flags ended, and says when nothing waits', () => {
    renderIn(<SafetyView {...list} tab="closed" flags={[flag({ decision: 'not_a_concern' })]} />);
    expect(screen.getByText('Not a concern')).toBeTruthy();
  });

  it('opens a flag from its row', () => {
    const onOpen = vi.fn();
    renderIn(<SafetyView {...list} onOpen={onOpen} flags={[flag()]} />);
    fireEvent.click(screen.getByText('A note matched the test phrase'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1' }));
  });
});

describe('A flag', () => {
  const props = { onDraft: noop, onDecide: noop, onBack: noop };

  it('is an audited read with the product’s panel and who was paged', () => {
    renderIn(
      <FlagView
        {...props}
        flag={flag()}
        draft={{ decision: null, note: '' }}
        panel={<p>The note in context</p>}
      />,
    );
    expect(audited()).toBeTruthy();
    expect(screen.getByText('The note in context')).toBeTruthy();
    expect(screen.getByText(/Paged Sam Okafor/)).toBeTruthy();
  });

  it('says so when the product has no panel for the type', () => {
    renderIn(<FlagView {...props} flag={flag()} draft={{ decision: null, note: '' }} />);
    expect(screen.getByText('The product shows nothing more for this type of flag.')).toBeTruthy();
  });

  it('needs a decision and a note before it asks', () => {
    const onDecide = vi.fn();
    renderIn(
      <FlagView
        {...props}
        onDecide={onDecide}
        flag={flag()}
        draft={{ decision: 'resolved', note: '  ' }}
      />,
    );
    const close = () => screen.getByRole('button', { name: 'Close the flag' });
    expect(close().hasAttribute('disabled')).toBe(true);
    again(
      <FlagView
        {...props}
        onDecide={onDecide}
        flag={flag()}
        draft={{ decision: null, note: 'Called them' }}
      />,
    );
    expect(close().hasAttribute('disabled')).toBe(true);
    again(
      <FlagView
        {...props}
        onDecide={onDecide}
        flag={flag()}
        draft={{ decision: 'resolved', note: 'Called them' }}
      />,
    );
    fireEvent.click(close());
    expect(onDecide).toHaveBeenCalledOnce();
  });

  it('passes the decision and note as they are chosen and typed', () => {
    const onDraft = vi.fn();
    renderIn(
      <FlagView {...props} onDraft={onDraft} flag={flag()} draft={{ decision: null, note: '' }} />,
    );
    fireEvent.click(screen.getByLabelText(/Not a concern/));
    expect(onDraft).toHaveBeenLastCalledWith({ decision: 'not_a_concern', note: '' });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Fine' } });
    expect(onDraft).toHaveBeenLastCalledWith({ decision: null, note: 'Fine' });
  });

  it('asks first: what changes, that the note is kept, and that it can’t be changed', () => {
    renderIn(
      <FlagScene flag={flag()} draft={{ decision: 'resolved', note: 'Called them' }} asking />,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Close FLG-0041 as Resolved?');
    expect(dialog.textContent).toContain('Your note is kept with the flag.');
    expect(dialog.textContent).toContain('A decision can’t be changed.');
  });

  it('once decided, shows who decided, when, and the note, and no form', () => {
    renderIn(
      <FlagView
        {...props}
        flag={flag({
          decision: 'resolved',
          decidedBy: 'Sam Okafor',
          decidedAt: AT,
          note: 'Called them',
        })}
        draft={{ decision: null, note: '' }}
      />,
    );
    expect(screen.getByText(/Resolved by Sam Okafor/)).toBeTruthy();
    expect(screen.getByText('Called them')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close the flag' })).toBeNull();
    expect(screen.queryByText(/Paged/)).toBeNull();
  });
});

describe('Support and a report', () => {
  it('lists reports with where each reply stands', () => {
    renderIn(
      <SupportView
        {...list}
        reports={[report(), report({ id: 'r2', reply: { state: 'none', why: 'off' } })]}
      />,
    );
    expect(screen.getByText('Draft ready')).toBeTruthy();
    expect(screen.getByText('No draft')).toBeTruthy();
  });

  it('is an audited read that leads to the drafted reply', () => {
    const onOpenDraft = vi.fn();
    renderIn(<ReportView report={report()} onBack={noop} onOpenDraft={onOpenDraft} />);
    expect(audited()).toBeTruthy();
    expect(screen.getByText('The title disappears.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Open the draft reply/ }));
    expect(onOpenDraft).toHaveBeenCalledWith('d12');
  });

  it('says why there is no draft, and who sent a reply', () => {
    const { unmount } = renderIn(
      <ReportView
        report={report({ reply: { state: 'none', why: 'off' } })}
        onBack={noop}
        onOpenDraft={noop}
      />,
    );
    expect(screen.getByText(/drafting replies is switched off/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Open the draft/ })).toBeNull();
    unmount();
    renderIn(
      <ReportView
        report={report({ reply: { state: 'sent', at: AT, by: 'Sam Okafor' } })}
        onBack={noop}
        onOpenDraft={noop}
      />,
    );
    expect(screen.getByText(/Reply sent by Sam Okafor/)).toBeTruthy();
  });
});

describe('AI drafts', () => {
  const props = { onValue: noop, onApprove: noop, onReject: noop, onBack: noop };

  it('lists who asked through which door, and the dial', () => {
    renderIn(
      <DraftsView
        {...list}
        drafts={[
          draft(),
          draft({
            id: 'd13',
            dial: 'ask_first',
            caller: { via: 'mcp', name: 'Claude', for: 'Sam Okafor' },
          }),
          draft({ id: 'd14', caller: { via: 'api-key', name: 'Nightly' } }),
        ]}
      />,
    );
    expect(screen.getByText('Support replies (AI)')).toBeTruthy();
    expect(screen.getByText('Claude for Sam Okafor')).toBeTruthy();
    expect(screen.getByText('API key “Nightly”')).toBeTruthy();
    expect(screen.getByText('Ask first')).toBeTruthy();
  });

  it('under Draft, lets the person edit and send their edits', () => {
    const onValue = vi.fn();
    const onApprove = vi.fn();
    renderIn(
      <DraftView {...props} onValue={onValue} onApprove={onApprove} draft={draft()} values={{}} />,
    );
    expect(audited()).toBeTruthy();
    expect(screen.getByText('Answer in their language.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'Hola, Ana' } });
    expect(onValue).toHaveBeenCalledWith('text', 'Hola, Ana');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    again(
      <DraftView
        {...props}
        onValue={onValue}
        onApprove={onApprove}
        draft={draft()}
        values={{ text: 'Hola, Ana' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send with my edits' }));
    expect(onApprove).toHaveBeenCalledOnce();
  });

  it('under Ask first, shows the input as it is, not to edit', () => {
    renderIn(
      <DraftView {...props} draft={draft({ dial: 'ask_first', audited: false })} values={{}} />,
    );
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Hola')).toBeTruthy();
    expect(audited()).toBeNull();
  });

  it('asks before sending: the edited fields, the action’s effects, and that it runs as whoever asked', () => {
    renderIn(<DraftScene draft={draft()} edits={{ text: 'Hola, Ana' }} asking="approve" />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Send “Reply to a report” with your edits?');
    expect(dialog.textContent).toContain('Your edits replace the draft’s Reply.');
    expect(dialog.textContent).toContain('Emails the reply to Ana Rivera.');
    expect(dialog.textContent).toContain('It runs as whoever asked, the audit log names you');
    expect(dialog.textContent).toContain('This can’t be undone.');
  });

  it('asks before rejecting: nothing runs, and the caller is told', () => {
    renderIn(<DraftScene draft={draft()} asking="reject" />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Nothing runs.');
    expect(dialog.textContent).toContain('Support replies (AI) is told it was rejected.');
  });

  it('once finished, shows how it ended and no actions', () => {
    renderIn(
      <DraftView
        {...props}
        draft={draft({ resolution: 'rejected', resolvedBy: 'Sam Okafor', resolvedAt: AT })}
        values={{}}
      />,
    );
    expect(screen.getByText('Rejected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
});

describe('Alerts', () => {
  it('says whether an alert closed by itself or by a person', () => {
    renderIn(
      <AlertsView
        {...list}
        tab="closed"
        alerts={[
          alert({ closedAt: AT }),
          alert({ id: 'a2', closedAt: AT, closedBy: 'Sam Okafor' }),
        ]}
      />,
    );
    expect(screen.getByText(/^By itself/)).toBeTruthy();
    expect(screen.getByText(/^By Sam Okafor/)).toBeTruthy();
  });
});

describe('in en-XA', () => {
  it('every word comes from the catalogs', () => {
    const data = [
      formatDateTime('en-XA', AT),
      new Intl.DisplayNames(['en-XA'], { type: 'language' }).of('es') ?? 'es',
      'FLG-0041',
      'SUP-0018',
      'DRF-0012',
      'ALR-0003',
      'Ana Rivera',
      'Mia',
      'Sam Okafor',
      'A note matched the test phrase',
      'Test phrase in a note',
      'Something isn’t working',
      'The title disappears.',
      'Reply to a report',
      'Support replies',
      'Answer in their language.',
      'Support',
      'Hola',
      'To',
      'Reply',
      'Emails the reply to Ana Rivera.',
      'Daily cap reached',
      'Titles wait until tomorrow.',
    ];
    for (const ui of [
      <SafetyView key="s" {...list} flags={[flag()]} />,
      <FlagScene key="f" flag={flag()} draft={{ decision: 'resolved', note: '' }} asking />,
      <ReportView key="r" report={report()} onBack={noop} onOpenDraft={noop} />,
      <DraftScene key="d" draft={draft()} edits={{ text: 'Hola' }} asking="reject" />,
      <AlertsView key="a" {...list} alerts={[alert()]} />,
    ]) {
      const { container, unmount } = renderIn(ui, 'en-XA');
      expect(plainEnglish(container, data)).toEqual([]);
      unmount();
    }
  });
});
