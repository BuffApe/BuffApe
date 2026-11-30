// Set review's QA report in the console, against the generation routes: the summary and each
// item's result, sending one item back (asked first) while the set waits and is read again, the
// publish dialog naming a flagged item, and no report without the feature or for a set no run wrote.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GEN, qaReport, RUN_ID } from '../../test/generation.tsx';
import type { Handlers } from '../../test/helpers.tsx';
import {
  DRAFT,
  FIRST,
  itemRoute,
  operators,
  reviewItem,
  row,
  SET_ID,
  set,
  setRoute,
  versionHandlers,
} from '../../test/inbox.tsx';
import { page, startConsole } from '../../test/people.tsx';

const REVIEW = `/inbox/reviews?item=${reviewItem.id}`;
const REPORT = `GET ${GEN}/sets/${SET_ID}/qa-report`;
const product = { catalogs: [{ en: { 'tips.kind': 'Tip' } }] };
const options = {
  ...product,
  contentKinds: { tip: { label: 'tips.kind' } },
  features: ['generation'],
};

const sent = (api: { calls: { key: string; body: unknown }[] }, key: string) =>
  api.calls.filter((c) => c.key === key);

function review() {
  const state = { set, report: qaReport(SET_ID, [DRAFT, FIRST]) };
  const handlers: Handlers = {
    ...operators,
    ...versionHandlers(),
    'GET /v1/admin/inbox': () => page([row(reviewItem)]),
    [itemRoute(reviewItem)]: () => ({ body: reviewItem }),
    [setRoute]: () => ({ body: state.set }),
    [REPORT]: () => ({ body: { report: state.report } }),
  };
  return { state, handlers };
}

describe('Set review · QA report', () => {
  it('shows the summary, the flagged item first, and each item’s result; opens the run', async () => {
    startConsole(review().handlers, REVIEW, options);
    expect(await screen.findByText('1 item flagged by AI QA')).toBeTruthy();
    const summary = screen.getByRole('region', { name: 'QA report · run GR-7K2M4P' });
    expect(within(summary).getByText('$0.0612')).toBeTruthy();
    // In the summary and on the item's panel.
    expect(screen.getAllByText('Regenerated')).toHaveLength(2);
    expect(screen.getByText('length: 214 characters; a tip has at most 160.')).toBeTruthy();
    expect(screen.getByText('AI QA: still says notes sync offline.')).toBeTruthy();
    expect(screen.getByText(/1 flagged\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open the run' }));
    await waitFor(() => expect(window.location.pathname).toBe('/content/runs'));
    expect(window.location.search).toBe(`?run=${RUN_ID}`);
  });

  it('sends one item back after asking; the set waits, read again until the item is back', async () => {
    const { state, handlers } = review();
    // The regenerated draft is saved in place: the same version, with new text.
    const first = { text: 'Un consejo para hoy' };
    const draft = { current: first };
    const firstRoute = Object.keys(handlers).find((k) => k.endsWith(`/versions/${FIRST}`)) ?? '';
    const readFirst = handlers[firstRoute] as () => { body: Record<string, unknown> };
    const api = startConsole(
      {
        ...handlers,
        [firstRoute]: () => {
          const read = readFirst();
          return { body: { ...read.body, content: draft.current } };
        },
        [`POST ${GEN}/versions/${FIRST}/send-back`]: (body) => {
          const note = (body as { note: string }).note;
          state.set = { ...set, state: 'qa' };
          state.report = {
            ...state.report,
            items: state.report.items.map((i) =>
              i.versionId === FIRST ? { ...i, result: 'working', note } : i,
            ),
          };
          return { body: {} };
        },
      },
      REVIEW,
      options,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Send daily back to regenerate' }));
    const sheet = await screen.findByRole('dialog', { name: 'Send “daily” back' });
    fireEvent.change(within(sheet).getByLabelText('Note'), {
      target: { value: 'Say the app keeps notes on the phone.' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('dialog', { name: 'Send “daily” back to regenerate' });
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();
    expect(sent(api, `POST ${GEN}/versions/${FIRST}/send-back`)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    expect(await screen.findByText('“daily” is regenerating.')).toBeTruthy();
    expect(sent(api, `POST ${GEN}/versions/${FIRST}/send-back`).map((c) => c.body)).toEqual([
      { note: 'Say the app keeps notes on the phone.' },
    ]);
    expect(
      await screen.findByText(
        'Regenerating with your note: “Say the app keeps notes on the phone.”',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve and publish' })).toBeNull();

    const daily = () => screen.getByRole('region', { name: 'Content of daily, version 1' });
    expect(daily().textContent).toContain('Un consejo para hoy');

    // Back from regenerating: the set returns to review, read again without a reload, with the
    // item's new draft (its run and tries changed; its version did not).
    const reads = sent(api, REPORT).length;
    const redoRun = '01928c6e-0000-7000-8000-000000000999';
    draft.current = { text: 'Las notas se sincronizan al volver la conexión' };
    state.set = {
      ...set,
      versions: set.versions.map((v) =>
        v.id === FIRST
          ? { ...v, runId: redoRun, qa: { passed: true, attempts: 1, reasons: [] } }
          : v,
      ),
    };
    state.report = qaReport(SET_ID, [DRAFT, FIRST]);
    await waitFor(() => expect(sent(api, REPORT).length).toBeGreaterThan(reads), {
      timeout: 5000,
    });
    expect(
      await screen.findByRole('button', { name: 'Approve and publish' }, { timeout: 5000 }),
    ).toBeTruthy();
    await waitFor(
      () => expect(daily().textContent).toContain('Las notas se sincronizan al volver la conexión'),
      { timeout: 5000 },
    );
    expect(daily().textContent).not.toContain('Un consejo para hoy');
    // The set is read again every few seconds while it waits: give it room on a busy machine.
  }, 20_000);

  it('the publish dialog names the flagged item', async () => {
    startConsole(review().handlers, REVIEW, options);
    await screen.findByText('1 item flagged by AI QA');
    await screen.findByRole('region', { name: 'Content of daily, version 1' });
    fireEvent.click(screen.getByRole('button', { name: 'Approve and publish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve and publish “Flow tips”' });
    expect(within(dialog).getByText(/Tip “daily” \(Spanish\) was flagged by AI QA/)).toBeTruthy();
  });

  it('a set no run wrote has no report, and nothing to send back alone', async () => {
    const { handlers } = review();
    startConsole({ ...handlers, [REPORT]: () => ({ body: { report: null } }) }, REVIEW, options);
    await screen.findByRole('region', { name: 'Content of daily, version 1' });
    expect(screen.queryByText(/QA report/)).toBeNull();
    expect(screen.queryByRole('button', { name: /back to regenerate/ })).toBeNull();
  });

  it('asks for no report without the generation feature', async () => {
    const api = startConsole(review().handlers, REVIEW, { ...options, features: [] });
    await screen.findByRole('region', { name: 'Content of daily, version 1' });
    expect(sent(api, REPORT)).toHaveLength(0);
    expect(screen.queryByText(/flagged/)).toBeNull();
  });
});
