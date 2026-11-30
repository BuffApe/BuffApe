// Replying to a report by hand (S18b): why no draft waits, the reply's language, Send asked first.
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIn } from '../../test/helpers.tsx';
import { ReportScene } from './queue-scenes.tsx';
import type { NoDraftWhy, ReportDetail } from './queue-types.ts';
import { ReportView } from './ReportView.tsx';

const noop = () => undefined;

const report = (over: Partial<ReportDetail> = {}): ReportDetail => ({
  id: 'r1',
  displayId: 'SUP-0021',
  category: 'Something isn’t working',
  from: 'Ana Rivera',
  locale: 'es',
  receivedAt: '2026-10-12T09:42:00.000Z',
  status: 'open',
  reply: { state: 'none', why: 'kept' },
  text: 'The title disappears.',
  about: null,
  byProfile: false,
  ...over,
});

const write = (over: Partial<{ text: string; onText: () => void; onSend: () => void }> = {}) => ({
  text: '',
  onText: noop,
  onSend: noop,
  ...over,
});

describe('a report with no draft', () => {
  it.each<[NoDraftWhy, RegExp]>([
    ['off', /drafting replies is switched off/],
    ['kept', /keeps what people write in them away from AI/],
    ['rejected', /drafted reply was rejected/],
    ['declined', /AI left this report to a person/],
  ])('says why (%s)', (why, text) => {
    renderIn(
      <ReportView
        report={report({ reply: { state: 'none', why } })}
        onBack={noop}
        onOpenDraft={noop}
      />,
    );
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('names who gets the reply and the language to write it in', () => {
    const { unmount } = renderIn(
      <ReportView report={report()} onBack={noop} onOpenDraft={noop} write={write()} />,
    );
    expect(screen.getByText(/Emailed to Ana Rivera. Write it in Spanish/)).toBeTruthy();
    unmount();
    renderIn(
      <ReportView
        report={report({ byProfile: true, from: 'Ama', locale: 'en' })}
        onBack={noop}
        onOpenDraft={noop}
        write={write()}
      />,
    );
    expect(screen.getByText(/the account’s members, naming Ama. Write it in English/)).toBeTruthy();
  });

  it('sends only once something is written', () => {
    const onSend = vi.fn();
    const onText = vi.fn();
    const { unmount } = renderIn(
      <ReportView report={report()} onBack={noop} onOpenDraft={noop} write={write({ onSend })} />,
    );
    const send = screen.getByRole('button', { name: 'Send the reply' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(screen.getByText('Write the reply first.')).toBeTruthy();
    unmount();
    renderIn(
      <ReportView
        report={report()}
        onBack={noop}
        onOpenDraft={noop}
        write={write({ text: 'Hola', onSend, onText })}
      />,
    );
    fireEvent.change(screen.getByLabelText('Your reply'), { target: { value: 'Hola, Ana' } });
    expect(onText).toHaveBeenCalledWith('Hola, Ana');
    fireEvent.click(screen.getByRole('button', { name: 'Send the reply' }));
    expect(onSend).toHaveBeenCalled();
  });

  it('offers no writing while a draft waits, or once the report is closed', () => {
    const drafted = { state: 'drafted', draftId: 'd', displayId: 'DRF-1' } as const;
    const { unmount } = renderIn(
      <ReportView
        report={report({ reply: drafted })}
        onBack={noop}
        onOpenDraft={noop}
        write={write()}
      />,
    );
    expect(screen.queryByLabelText('Your reply')).toBeNull();
    unmount();
    renderIn(
      <ReportView
        report={report({ status: 'resolved' })}
        onBack={noop}
        onOpenDraft={noop}
        write={write()}
      />,
    );
    expect(screen.queryByLabelText('Your reply')).toBeNull();
  });
});

describe('sending a reply', () => {
  it('asks first: who is emailed, that the report closes, and no undo', () => {
    renderIn(<ReportScene report={report()} reply="Hola" sending="asking" />);
    const dialog = screen.getByRole('dialog', { name: 'Send the reply to SUP-0021?' });
    expect(within(dialog).getByText(/emailed to Ana Rivera, as you wrote it/)).toBeTruthy();
    expect(within(dialog).getByText(/closes as replied/)).toBeTruthy();
    expect(within(dialog).getByText(/can’t be taken back/)).toBeTruthy();
  });

  it('for a profile, names the members; refused when nobody is left to email', () => {
    renderIn(
      <ReportScene
        report={report({ byProfile: true, from: 'Ama' })}
        reply="Hello"
        sending="unreachable"
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/each of the account’s members .* naming Ama/)).toBeTruthy();
    expect(within(dialog).getByText(/Nobody can be emailed this reply any more/)).toBeTruthy();
  });

  it('says it was sent', () => {
    renderIn(
      <ReportScene
        report={report({
          status: 'resolved',
          reply: { state: 'sent', at: '2026-10-12T10:00:00.000Z', by: 'Sam' },
        })}
        sent
      />,
    );
    expect(screen.getByText('Reply sent. SUP-0021 is closed.')).toBeTruthy();
  });
});
