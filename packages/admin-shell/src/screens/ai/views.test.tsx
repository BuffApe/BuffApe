// The AI views: AI › Calls with its filters and totals, and one call in full (streamed steps and
// tool calls, why it ended as it did, what answered instead, the audit line). English, Spanish
// and en-XA.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorState } from '../../components/states.tsx';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { AiCallsView, type AiCallsViewProps } from './AiCallsView.tsx';
import { CallDetailView, type CallDetailViewProps } from './CallDetailView.tsx';
import type { AiCallDetail, CallRow } from './types.ts';

const noop = () => undefined;
const id = (n: number) => `01928c6e-6000-7000-8000-${String(n).padStart(12, '0')}`;
const SESSION = '01928c6e-5000-7000-8000-000000000001';

const base: CallRow = {
  id: id(1),
  at: '2026-10-12T13:52:04.000Z',
  purpose: 'notes.ask',
  profileVersion: 2,
  runtime: 'direct',
  provider: 'google-vertex',
  model: 'gemini-2.5-flash',
  status: 'ok',
  fallbackUsed: false,
  locale: 'en',
  tokensIn: 1212,
  tokensOut: 64,
  costMicroUsd: 524,
  latencyMs: 1940,
  requestId: 'req-2',
  streamed: true,
};
const timedOut: CallRow = {
  ...base,
  id: id(2),
  at: '2026-10-12T13:52:02.000Z',
  provider: 'anthropic',
  model: 'claude-haiku-5-5',
  status: 'timeout',
  fallbackUsed: true,
  tokensIn: 1180,
  tokensOut: 0,
  costMicroUsd: 1180,
  latencyMs: 1500,
};
const interrupted: CallRow = {
  ...base,
  id: id(3),
  purpose: 'notes.title',
  provider: 'anthropic',
  model: 'claude-haiku-5-5',
  status: 'aborted',
  requestId: 'req-3',
};
const oneShot: CallRow = { ...interrupted, id: id(4), status: 'ok', streamed: false };
const calls = [base, timedOut, interrupted, oneShot];
const totals = {
  calls: 1284,
  costMicroUsd: 1_936_400,
  tokensIn: 1_104_600,
  tokensOut: 61_250,
  p50Ms: 690,
  p95Ms: 2310,
};

/** Data shown as written in every language: keys, models, providers, payloads. */
const data = [
  'notes.ask',
  'notes.title',
  'google-vertex',
  'gemini-2.5-flash',
  'anthropic',
  'claude-haiku-5-5',
  'direct',
  'personal',
  'authoring',
  'search_notes',
  'req-2',
];

const list = (props: Partial<AiCallsViewProps> = {}) => (
  <AiCallsView
    calls={calls}
    totals={totals}
    filters={{}}
    onFilters={noop}
    onOpen={noop}
    {...props}
  />
);

describe('AiCallsView', () => {
  it('lists each call: when, purpose, streamed or not, model, result, fallback, tokens, cost, time', () => {
    const onOpen = vi.fn();
    renderIn(list({ onOpen }));
    const table = screen.getByRole('table', { name: 'AI calls' });
    const rows = within(table).getAllByRole('row').slice(1);
    const [answered, first, stopped, plain] = rows as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(within(answered).getByText(formatDateTime('en', base.at))).toBeTruthy();
    expect(within(answered).getByText('Streamed')).toBeTruthy();
    expect(within(answered).getByText('Profile version 2')).toBeTruthy();
    expect(within(answered).getByText('gemini-2.5-flash')).toBeTruthy();
    expect(within(answered).getByText('Done')).toBeTruthy();
    expect(within(answered).getByText('1,212 in, 64 out')).toBeTruthy();
    expect(within(answered).getByText('$0.000524')).toBeTruthy();
    expect(within(answered).getByText('1,940 ms')).toBeTruthy();
    // The pair: the attempt that timed out says a fallback answered.
    expect(within(first).getByText('Timed out')).toBeTruthy();
    expect(within(first).getByText('Fallback used')).toBeTruthy();
    expect(within(stopped).getByText('Interrupted')).toBeTruthy();
    expect(within(plain).queryByText('Streamed')).toBeNull();
    fireEvent.click(within(first).getByText('Timed out'));
    expect(onOpen).toHaveBeenCalledWith(timedOut.id);
  });

  it('shows the totals for the filters: calls, cost, tokens and the p50 and p95 times', () => {
    renderIn(list());
    const sum = screen.getByRole('region', { name: 'Totals for these filters' });
    const value = (label: string) =>
      within(sum).getByText(label).parentElement?.querySelector('dd')?.textContent;
    expect(value('Calls')).toBe('1,284');
    expect(value('Cost')).toBe('$1.9364');
    expect(value('Tokens')).toBe('1,165,850');
    expect(within(sum).getByText('1,104,600 in, 61,250 out')).toBeTruthy();
    expect(value('Time, p50')).toBe('690 ms');
    expect(value('Time, p95')).toBe('2,310 ms');
  });

  it('says None for the times when nothing matches, and leaves totals out until they are counted', () => {
    const { unmount } = renderIn(
      list({
        calls: [],
        filters: { ref: SESSION },
        totals: { ...totals, calls: 0, p50Ms: null, p95Ms: null },
      }),
    );
    expect(screen.getAllByText('None')).toHaveLength(2);
    expect(screen.getByText('No AI calls match these filters.')).toBeTruthy();
    unmount();
    renderIn(list({ calls: [], totals: undefined }));
    expect(screen.queryByRole('region', { name: 'Totals for these filters' })).toBeNull();
    expect(screen.getByText('No AI calls yet.')).toBeTruthy();
  });

  it('filters by purpose, result and a reference the product attached', () => {
    const onFilters = vi.fn();
    renderIn(list({ onFilters }));
    const form = screen.getByRole('form', { name: 'Filter AI calls' });
    fireEvent.change(within(form).getByLabelText('Purpose'), { target: { value: ' notes.ask ' } });
    fireEvent.change(within(form).getByLabelText('Result'), { target: { value: 'aborted' } });
    fireEvent.change(within(form).getByLabelText('Reference'), { target: { value: SESSION } });
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(onFilters).toHaveBeenCalledWith({
      purpose: 'notes.ask',
      status: 'aborted',
      ref: SESSION,
    });
    fireEvent.change(within(form).getByLabelText('Reference'), { target: { value: ' ' } });
    fireEvent.change(within(form).getByLabelText('Purpose'), { target: { value: '' } });
    fireEvent.change(within(form).getByLabelText('Result'), { target: { value: '' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(onFilters).toHaveBeenLastCalledWith({});
  });

  it('shows loading or an error instead of the list, and more on request', () => {
    const onMore = vi.fn();
    const { unmount } = renderIn(list({ hasMore: true, onMore }));
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(onMore).toHaveBeenCalled();
    unmount();
    renderIn(
      list({ state: <ErrorState error={new Error('x')} onRetry={noop} />, hasMore: true, onMore }),
    );
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(list(), 'es');
    expect(screen.getByRole('region', { name: 'Totales para estos filtros' })).toBeTruthy();
    expect(screen.getAllByText('En streaming').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Interrumpida').length).toBeGreaterThan(1); // a row and the filter
    expect(screen.getByLabelText('Referencia')).toBeTruthy();
    unmount();
    const { container } = renderIn(list(), 'en-XA');
    const dates = calls.map((c) => formatDateTime('en-XA', c.at));
    expect(plainEnglish(container, [...data, ...dates, 'ms'])).toEqual([]);
  });
});

const streamed: AiCallDetail = {
  ...base,
  class: 'personal',
  input: { question: 'When did I pick up the bike?' },
  steps: [
    {
      text: '',
      toolCalls: [
        { tool: 'search_notes', input: { query: 'bike' }, output: [{ title: 'Pick up the bike' }] },
        { tool: 'calendar', input: { day: 'today' }, error: 'Not connected' },
      ],
    },
    { text: 'On 28 September.', toolCalls: [] },
  ],
  output: 'On 28 September.',
  refs: { sessionId: SESSION },
  error: null,
  checks: [],
};
const killed: AiCallDetail = {
  ...oneShot,
  id: id(9),
  status: 'killed',
  fallbackUsed: true,
  tokensIn: 0,
  tokensOut: 0,
  costMicroUsd: 0,
  latencyMs: 3,
  class: 'authoring',
  input: { body: 'Pack the tent' },
  output: null,
  steps: null,
  refs: {},
  error: null,
  checks: [],
  requestId: null,
};
/** Checks a product noted on a call's answer. */
const checks = [
  { check: 'reveal', passed: false },
  { check: 'praise', passed: true },
];

const detail = (props: Partial<CallDetailViewProps> = {}) => (
  <CallDetailView
    call={streamed}
    audited={false}
    sameRequest={[]}
    onOpen={noop}
    onBack={noop}
    {...props}
  />
);

describe('CallDetailView', () => {
  it('shows what went in, each step with its tool calls, and what came out', () => {
    renderIn(detail());
    expect(screen.getByRole('heading', { level: 1, name: 'notes.ask' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Input' })).toBeTruthy();
    expect(screen.getByText(/When did I pick up the bike/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: '2 steps' })).toBeTruthy();
    const first = screen.getByRole('heading', { name: 'Step 1' }).closest('section') as HTMLElement;
    expect(within(first).getByText('2 tool calls')).toBeTruthy();
    expect(within(first).getByText('search_notes')).toBeTruthy();
    expect(within(first).getByText(/"query": "bike"/)).toBeTruthy();
    expect(within(first).getByText(/Pick up the bike/)).toBeTruthy();
    // A tool that failed says so, with its error.
    expect(within(first).getByText('The tool failed')).toBeTruthy();
    expect(within(first).getByText('Not connected')).toBeTruthy();
    const second = screen
      .getByRole('heading', { name: 'Step 2' })
      .closest('section') as HTMLElement;
    expect(within(second).getByText('No tool calls')).toBeTruthy();
    expect(within(second).getByText('On 28 September.')).toBeTruthy();
    const output = screen
      .getByRole('heading', { name: 'Output' })
      .closest('section') as HTMLElement;
    expect(within(output).getByText('On 28 September.')).toBeTruthy();
    // A call that ended well has no banner of its own: the one alert is the tool's.
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('beside it: time, tokens and cost, then how it ran and where it came from', () => {
    renderIn(detail());
    const numbers = screen.getByRole('region', { name: 'Time, tokens and cost' });
    expect(within(numbers).getByText('1,940 ms')).toBeTruthy();
    expect(within(numbers).getByText('1,276')).toBeTruthy();
    expect(within(numbers).getByText('$0.000524')).toBeTruthy();
    const facts = screen.getByRole('region', { name: 'About this call' });
    expect(within(facts).getByText('Done')).toBeTruthy();
    expect(within(facts).getByText('Streamed')).toBeTruthy();
    expect(within(facts).getByText('personal')).toBeTruthy();
    expect(within(facts).getByText('Version 2')).toBeTruthy();
    expect(within(facts).getByText('gemini-2.5-flash')).toBeTruthy();
    expect(within(facts).getByText('English')).toBeTruthy();
    expect(within(facts).getByText(`sessionId: ${SESSION}`)).toBeTruthy();
    expect(within(facts).getByText('req-2')).toBeTruthy();
    expect(within(facts).getAllByRole('button', { name: 'Copy' })).toHaveLength(2);
  });

  it('beside it: the checks the product noted, in order, passed or failed; none, no section', () => {
    const { unmount } = renderIn(detail({ call: { ...streamed, checks } }));
    const section = screen
      .getByRole('heading', { name: 'Checks' })
      .closest('section') as HTMLElement;
    const items = within(section).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Failedreveal', 'Passedpraise']);
    unmount();
    renderIn(detail());
    expect(screen.queryByRole('heading', { name: 'Checks' })).toBeNull();
  });

  it('says the view is recorded only when the call’s class carries personal data', () => {
    const { unmount } = renderIn(detail({ audited: true }));
    expect(screen.getByRole('note').textContent).toBe('This view is recorded in the audit log.');
    unmount();
    renderIn(detail());
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('a switched-off call: why it never reached AI, that the fallback answered, nothing recorded out', () => {
    renderIn(detail({ call: killed }));
    const banner = screen.getByRole('status');
    expect(within(banner).getByText('Switched off')).toBeTruthy();
    expect(
      within(banner).getByText(
        'The kill switch for notes.title was off, so the call never reached AI.',
      ),
    ).toBeTruthy();
    expect(within(banner).getByText('The purpose’s own fallback answered instead.')).toBeTruthy();
    const output = screen
      .getByRole('heading', { name: 'Output' })
      .closest('section') as HTMLElement;
    expect(within(output).getByText('Nothing recorded.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /steps/ })).toBeNull();
    const facts = screen.getByRole('region', { name: 'About this call' });
    expect(within(facts).getAllByText('None')).toHaveLength(2); // references, request ID
    expect(within(facts).queryByText('Streamed')).toBeNull();
  });

  it('a first attempt that timed out: the next candidate answered in the same request, listed below', () => {
    const onOpen = vi.fn();
    renderIn(
      detail({
        call: { ...streamed, ...timedOut, steps: null, error: 'No first token within 1500 ms' },
        sameRequest: [base],
        onOpen,
      }),
    );
    const banner = screen.getByRole('alert');
    expect(within(banner).getByText('Timed out')).toBeTruthy();
    expect(within(banner).getByText('No first token within 1500 ms')).toBeTruthy();
    expect(within(banner).getByText(/next candidate took over in another call/)).toBeTruthy();
    const same = screen.getByRole('table', { name: 'Other calls in the same request' });
    fireEvent.click(within(same).getByText('gemini-2.5-flash'));
    expect(onOpen).toHaveBeenCalledWith(base.id);
  });

  it('says when nothing answered in its place, and adds nothing for an interrupted stream', () => {
    const { unmount } = renderIn(
      detail({ call: { ...streamed, status: 'error', error: 'Overloaded' } }),
    );
    expect(screen.getByText('The call failed.')).toBeTruthy();
    expect(screen.getByText('Nothing answered in its place.')).toBeTruthy();
    unmount();
    renderIn(detail({ call: { ...streamed, status: 'aborted' } }));
    expect(screen.getByText(/The caller stopped it/)).toBeTruthy();
    expect(screen.queryByText(/answered/)).toBeNull();
  });

  it('goes back when asked, and has no back button without a way back', () => {
    const onBack = vi.fn();
    const { unmount } = renderIn(detail({ onBack }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalled();
    unmount();
    renderIn(detail({ onBack: undefined }));
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(detail({ call: killed, audited: true }), 'es');
    expect(screen.getAllByText('Desactivada')).toHaveLength(2); // the banner and the result
    expect(screen.getByText(/El interruptor de emergencia de notes\.title/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Entrada' })).toBeTruthy();
    unmount();
    const call = { ...streamed, checks };
    const es = renderIn(detail({ call }), 'es');
    expect(screen.getByRole('heading', { name: 'Comprobaciones' })).toBeTruthy();
    expect([screen.getByText('No pasó'), screen.getByText('Pasó')]).toHaveLength(2);
    es.unmount();
    const { container } = renderIn(
      detail({ call, audited: true, sameRequest: [timedOut] }),
      'en-XA',
    );
    const dates = [base.at, timedOut.at].map((at) => formatDateTime('en-XA', at));
    expect(plainEnglish(container, [...data, ...dates, 'ms', 'calendar', 'English'])).toEqual([]);
  });
});
