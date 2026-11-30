// Dials and Playbooks (v0.6, version P2): each action's risk, dial and record; a change picked in
// the sheet and asked first with its undo; playbooks listed and read, never edited. English and
// en-XA.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { DialSheet, useDialConfirms } from './DialSheet.tsx';
import { DialsView } from './DialsView.tsx';
import { PlaybooksView, PlaybookView } from './PlaybooksView.tsx';
import { DialsScene } from './scenes.tsx';
import type { DialRow, PlaybookDetail } from './types.ts';

const AT = '2026-10-09T10:12:00.000Z';
const reply: DialRow = {
  key: 'inbox.reply_to_report',
  action: 'Reply to a report',
  risk: 'high',
  alwaysHuman: false,
  dial: 'draft',
  changed: null,
  records: { approved: 4, edited: 9, rejected: 1 },
};
const pause: DialRow = {
  key: 'profiles.pause_profile',
  action: 'Pause a profile',
  risk: 'high',
  alwaysHuman: true,
  dial: 'ask_first',
  changed: { by: 'Ana Rivera', at: AT },
  records: { approved: 0, edited: 0, rejected: 0 },
};
const resend: DialRow = {
  ...reply,
  key: 'identity.resend',
  action: 'Resend',
  risk: 'low',
  dial: 'off',
};

describe('Dials', () => {
  it('lists each action with its risk, dial, who changed it and its record', () => {
    renderIn(<DialsView dials={[reply, pause, resend]} onChange={() => {}} />);
    expect(screen.getByText('inbox.reply_to_report')).toBeTruthy();
    expect(screen.getAllByText('High risk')).toHaveLength(2);
    expect(screen.getByText('Low risk')).toBeTruthy();
    expect(screen.getByText('Always a person')).toBeTruthy();
    expect(screen.getAllByText('As it starts')).toHaveLength(2);
    expect(screen.getByText(`Changed by Ana Rivera, ${formatDateTime('en', AT)}`)).toBeTruthy();
    expect(screen.getAllByText('4 approved, 9 edited, and 1 rejected')).toHaveLength(2);
    expect(screen.getByText('Nothing asked yet')).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
  });

  it('opens an action’s dial', () => {
    const onChange = vi.fn();
    renderIn(<DialsView dials={[reply]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change the dial for Reply to a report' }));
    expect(onChange).toHaveBeenCalledWith(reply);
  });

  it('says plainly when nothing is offered', () => {
    renderIn(<DialsView dials={[]} onChange={() => {}} />);
    expect(screen.getByText(/No actions are offered/)).toBeTruthy();
  });

  it('picks a level in the sheet, saying what each does; the same level can’t be saved', () => {
    const onValue = vi.fn();
    const onSave = vi.fn();
    const { unmount } = renderIn(
      <DialSheet row={reply} value="draft" onValue={onValue} onSave={onSave} onClose={() => {}} />,
    );
    const sheet = screen.getByRole('dialog', { name: 'Dial for Reply to a report' });
    expect(within(sheet).getByText('High-risk actions start at Draft.')).toBeTruthy();
    expect(within(sheet).getByText(/a person edits it, then sends it/)).toBeTruthy();
    expect(
      (within(sheet).getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(within(sheet).getByRole('radio', { name: /Ask first/ }));
    expect(onValue).toHaveBeenCalledWith('ask_first');
    unmount();
    renderIn(
      <DialSheet row={reply} value="off" onValue={onValue} onSave={onSave} onClose={() => {}} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onSave).toHaveBeenCalled();
  });

  it('asks first: from what to what, what callers meet, and the undo', () => {
    renderIn(<DialsScene dials={[reply]} change={{ key: reply.key, to: 'off' }} asking />);
    const dialog = screen.getByRole('dialog', { name: 'Change the dial for Reply to a report?' });
    expect(within(dialog).getByText('From Draft to Off.')).toBeTruthy();
    expect(within(dialog).getByText(/MCP clients that ask for it are refused/)).toBeTruthy();
    expect(within(dialog).getByText('Drafts already waiting stay as they are.')).toBeTruthy();
    expect(dialog.textContent).toContain('Set it back to Draft here at any time.');
    expect(within(dialog).getByRole('button', { name: 'Set to Off' })).toBeTruthy();
  });

  it('says it worked in words', () => {
    function Done() {
      return <p>{useDialConfirms().change(pause, 'draft').done}</p>;
    }
    renderIn(<Done />);
    expect(screen.getByText('Pause a profile is now Draft.')).toBeTruthy();
  });

  it('shows the sheet in a scene, and takes every word from the catalogs in en-XA', () => {
    const { container } = renderIn(
      <DialsScene dials={[reply, pause]} change={{ key: pause.key, to: 'draft' }} />,
      'en-XA',
    );
    const data = [
      'inbox.reply_to_report',
      'profiles.pause_profile',
      'Reply to a report',
      'Pause a profile',
      'Ana Rivera',
      formatDateTime('en-XA', AT),
      'and',
    ];
    expect(plainEnglish(container, data)).toEqual([]);
  });
});

const support: PlaybookDetail = {
  key: 'support',
  title: 'Support',
  body: '# Support\n\n- Reply in **their** language.',
};

describe('Playbooks', () => {
  it('lists playbooks with their prompt, and opens one', () => {
    const onOpen = vi.fn();
    renderIn(<PlaybooksView playbooks={[support]} onOpen={onOpen} />);
    expect(screen.getByText('support')).toBeTruthy();
    fireEvent.click(screen.getByText('Support'));
    expect(onOpen).toHaveBeenCalledWith(support);
  });

  it('says how to add one when there are none', () => {
    renderIn(<PlaybooksView playbooks={[]} onOpen={() => {}} />);
    expect(screen.getByText(/Add Markdown files to the product's playbooks folder/)).toBeTruthy();
  });

  it('reads one, read-only, with its prompt and a way back', () => {
    const onBack = vi.fn();
    renderIn(<PlaybookView playbook={support} onBack={onBack} />);
    expect(screen.getByText(/Read-only: it changes in the product's code/)).toBeTruthy();
    expect(screen.getByText('MCP clients get it as the prompt support.')).toBeTruthy();
    expect(screen.getByText('their').tagName).toBe('STRONG');
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All playbooks' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('takes every word from the catalogs in en-XA', () => {
    const { container } = renderIn(<PlaybookView playbook={support} onBack={() => {}} />, 'en-XA');
    const data = [
      'Support',
      'support',
      'Reply in',
      'their',
      'language.',
      formatDateTime('en-XA', AT),
    ];
    expect(plainEnglish(container, data)).toEqual([]);
  });
});
