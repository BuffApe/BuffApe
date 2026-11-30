// AI › Calls against a fake API: the filters in the address reach the list and the totals, a row
// opens the call, the audit line shows only when the server recorded the read, and the exported
// CallDetail opens a call of the same request in place.
import type { AiCallDetail, AiCallRow } from '@buffcore/contracts/ai';
import { createClient } from '@buffcore/sdk';
import { QueryClient, QueryClientProvider } from '@buffcore/sdk/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createAdmin } from '../../admin.tsx';
import { AdminContext } from '../../admin-context.ts';
import { fakeFetch, type Handlers, owner, product, renderIn } from '../../test/helpers.tsx';
import { CallDetail } from './CallDetail.tsx';

const id = (n: number) => `01928c6e-6000-7000-8000-${String(n).padStart(12, '0')}`;
const SESSION = '01928c6e-5000-7000-8000-000000000001';

const row = (n: number, fields: Partial<AiCallRow> = {}): AiCallRow => ({
  id: id(n),
  at: '2026-10-12T13:52:04.000Z',
  purpose: 'notes.ask',
  profileVersion: 2,
  runtime: 'direct',
  provider: 'anthropic',
  model: 'claude-haiku-5-5',
  status: 'ok',
  fallbackUsed: false,
  locale: 'en',
  tokensIn: 10,
  tokensOut: 2,
  costMicroUsd: 20,
  latencyMs: 640,
  requestId: 'req-1',
  streamed: true,
  ...fields,
});
const detail = (call: AiCallRow): AiCallDetail => ({
  ...call,
  class: 'personal',
  input: { question: 'Which notes mention tea?' },
  output: 'Two of them.',
  steps: [{ text: 'Searching.', toolCalls: [] }],
  refs: { sessionId: SESSION },
  error: null,
  checks: [{ check: 'reveal', passed: false }],
});
const first = row(1, { status: 'timeout', fallbackUsed: true });
const second = row(2);

const handlers: Handlers = {
  'GET /v1/me': () => ({ body: owner }),
  'GET /v1/admin/ops/switches': () => ({ body: { items: [] } }),
  'GET /v1/admin/ai/calls': () => ({ body: { items: [second, first], nextCursor: null } }),
  'GET /v1/admin/ai/calls/totals': () => ({
    body: { calls: 2, costMicroUsd: 40, tokensIn: 20, tokensOut: 4, p50Ms: 640, p95Ms: 640 },
  }),
  [`GET /v1/admin/ai/calls/${first.id}`]: () => ({
    body: { call: detail(first), sameRequest: [second], audited: true },
  }),
  [`GET /v1/admin/ai/calls/${second.id}`]: () => ({
    body: { call: { ...detail(second), class: 'authoring' }, sameRequest: [first], audited: false },
  }),
};

describe('AI › Calls', () => {
  it('sends the filters from the address to the list and the totals, and opens a call', async () => {
    window.history.replaceState(null, '', `/ai/calls?ref=${SESSION}&status=nope`);
    const api = fakeFetch(handlers);
    const Admin = createAdmin({
      apiUrl: 'http://api.test',
      product: { ...product, features: ['ai'] },
      fetch: api.fetch,
    });
    render(<Admin />);
    const table = await screen.findByRole('table', { name: 'AI calls' });
    const sum = await screen.findByRole('region', { name: 'Totals for these filters' });
    expect(within(sum).getByText('2')).toBeTruthy();
    const urls = vi.mocked(api.fetch).mock.calls.map(([url]) => String(url));
    // An unknown status filters nothing; the reference reaches both reads.
    expect(urls.filter((u) => u.includes('/v1/admin/ai/calls'))).toEqual(
      expect.arrayContaining([
        expect.stringMatching(new RegExp(`/v1/admin/ai/calls\\?limit=50&ref=${SESSION}$`)),
        expect.stringMatching(new RegExp(`/v1/admin/ai/calls/totals\\?ref=${SESSION}$`)),
      ]),
    );

    fireEvent.click(within(table).getByText('Timed out'));
    expect(await screen.findByText('This view is recorded in the audit log.')).toBeTruthy();
    expect(window.location.search).toContain(`call=${first.id}`);
    expect(window.location.search).toContain(`ref=${SESSION}`);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('table', { name: 'AI calls' })).toBeTruthy();
    expect(window.location.search).not.toContain('call=');
  });
});

describe('CallDetail, for products', () => {
  it('shows a call, the audit line only when recorded, and opens one of its request in place', async () => {
    const api = fakeFetch(handlers);
    const client = createClient({ baseUrl: 'http://api.test', fetch: api.fetch });
    const onBack = vi.fn();
    renderIn(
      <QueryClientProvider client={new QueryClient()}>
        <AdminContext.Provider value={{ api: client } as never}>
          <CallDetail callId={first.id} onBack={onBack} />
        </AdminContext.Provider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('This view is recorded in the audit log.')).toBeTruthy();
    // The checks the product noted on the call, as the route gives them.
    expect(screen.getByRole('heading', { name: 'Checks' })).toBeTruthy();
    expect(screen.getByText('reveal')).toBeTruthy();
    const same = screen.getByRole('table', { name: 'Other calls in the same request' });
    fireEvent.click(within(same).getByText('Done'));
    expect(await screen.findByText('authoring')).toBeTruthy();
    expect(screen.queryByText('This view is recorded in the audit log.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalled();
  });
});
