// Content › Runs in the console, against the generation routes: the list, starting a run (the
// estimate, a dialog before anything is spent, a refused input), a run working, done and
// cancelled with each item's checks and tries, cancelling after asking, and provenance one click
// from an item.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EN, item, V3 } from '../../test/content.tsx';
import { BASE, contentApi, tipOptions } from '../../test/content-api.tsx';
import {
  cancelledRun,
  doneRun,
  GEN,
  provenance,
  RUN_ID,
  RUN_SET,
  runRow,
  workingRun,
} from '../../test/generation.tsx';
import type { Handlers } from '../../test/helpers.tsx';
import { page, startConsole } from '../../test/people.tsx';

const LIST = '/content/runs';
const RUN = `${LIST}?run=${RUN_ID}`;
const options = { ...tipOptions, features: ['generation'] };

const sent = (api: { calls: { key: string; body: unknown }[] }, key: string) =>
  api.calls.filter((c) => c.key === key).map((c) => c.body);

/** The generation routes, over what the server remembers. */
function generationApi(start = doneRun) {
  const state = { run: start };
  const handlers: Handlers = {
    ...contentApi().handlers,
    [`GET ${GEN}/runs`]: () => page([runRow]),
    [`GET ${GEN}/runs/${RUN_ID}`]: () => ({ body: state.run }),
    [`GET ${GEN}/kinds`]: () => ({
      body: { items: [{ kind: 'tip', purpose: 'content.generate.tip' }] },
    }),
    [`GET ${GEN}/estimate`]: () => ({
      body: { estimate: { costMicroUsd: 48_000, seconds: 240, calls: 20 } },
    }),
  };
  return { state, handlers };
}

describe('Content › Runs', () => {
  it('lists runs with their status, items and cost; a row opens the run', async () => {
    startConsole(generationApi().handlers, LIST, options);
    const list = await screen.findByRole('table', { name: 'Generation runs' });
    expect(within(list).getByText('Tips · November')).toBeTruthy();
    expect(within(list).getByText('Done')).toBeTruthy();
    expect(within(list).getByText('1 flagged')).toBeTruthy();
    expect(within(list).getByText('$0.05')).toBeTruthy();
    fireEvent.click(within(list).getByText('Tips · November'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Tips · November' })).toBeTruthy();
    expect(window.location.search).toBe(`?run=${RUN_ID}`);
  });

  it('starts a run: the estimate, then a dialog that says what it spends; then the run opens', async () => {
    const { state, handlers } = generationApi();
    const api = startConsole(
      {
        ...handlers,
        [`POST ${GEN}/runs`]: (body) => {
          state.run = { ...workingRun, setTitle: (body as { title: string }).title };
          return { body: state.run };
        },
      },
      LIST,
      options,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Start a run' }));
    const sheet = await screen.findByRole('dialog', { name: 'Start a run' });
    expect(await within(sheet).findByText('About $0.048 and 4 minutes')).toBeTruthy();
    expect(within(sheet).getByText('content.generate.tip')).toBeTruthy();
    fireEvent.change(within(sheet).getByLabelText('New set'), {
      target: { value: 'Tips · December' },
    });
    fireEvent.change(within(sheet).getByLabelText('Input'), {
      target: { value: '{ "topic": "the end of the year", "count": 6 }' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Start run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Start a run for “Tips · December”' });
    expect(
      within(dialog).getByText('It spends about $0.048 on AI calls, more if items regenerate.'),
    ).toBeTruthy();
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();
    expect(sent(api, `POST ${GEN}/runs`)).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start run' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Tips · December' })).toBeTruthy();
    expect(sent(api, `POST ${GEN}/runs`)).toEqual([
      { kind: 'tip', title: 'Tips · December', input: { topic: 'the end of the year', count: 6 } },
    ]);
    expect(window.location.search).toBe(`?run=${RUN_ID}`);
  });

  it('says when there is no estimate; a refused input reopens the sheet with what to fix', async () => {
    const api = startConsole(
      {
        ...generationApi().handlers,
        [`GET ${GEN}/estimate`]: () => ({ body: { estimate: null } }),
        [`POST ${GEN}/runs`]: () => ({
          status: 400,
          body: {
            code: 'validation_failed',
            messageKey: 'core.errors.validationFailed',
            details: { issues: [{ path: 'count', message: 'Required' }] },
          },
        }),
      },
      LIST,
      options,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Start a run' }));
    let sheet = await screen.findByRole('dialog', { name: 'Start a run' });
    expect(await within(sheet).findByText('No estimate yet')).toBeTruthy();
    fireEvent.change(within(sheet).getByLabelText('New set'), { target: { value: 'Tips' } });
    fireEvent.change(within(sheet).getByLabelText('Input'), { target: { value: '{ "count": ' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Start run' }));
    // Not JSON: said in the sheet, nothing asked or sent.
    expect(await within(sheet).findByText(/This isn’t JSON yet/)).toBeTruthy();
    fireEvent.change(within(sheet).getByLabelText('Input'), { target: { value: '{}' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Start run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Start a run for “Tips”' });
    expect(within(dialog).getByText(/There is no estimate yet/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start run' }));
    sheet = await screen.findByRole('dialog', { name: 'Start a run' });
    expect(await within(sheet).findByText('count')).toBeTruthy();
    expect(sent(api, `POST ${GEN}/runs`)).toEqual([{ kind: 'tip', title: 'Tips', input: {} }]);
  });
});

describe('Content › a run', () => {
  it('done: each item’s result, tries, checks and reasons; the review opens in the Inbox', async () => {
    const api = startConsole(
      {
        ...generationApi().handlers,
        'GET /v1/admin/inbox': () => page([{ id: 'review-1', kind: 'set_review' }]),
      },
      RUN,
      options,
    );
    const items = await screen.findByRole('table', { name: 'The run’s items' });
    expect(within(items).getByText('Regenerated')).toBeTruthy();
    expect(within(items).getByText('Flagged')).toBeTruthy();
    expect(within(items).getByText('length: 214 characters; a tip has at most 160.')).toBeTruthy();
    expect(within(items).getByText('AI QA: says notes sync without a connection.')).toBeTruthy();
    expect(within(items).getByText('no_links: links to a help page.')).toBeTruthy();
    expect(screen.getByText('Estimated $0.048')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel run' })).toBeNull();
    // The review's Inbox item is read once the run is done.
    await waitFor(() => expect(sent(api, 'GET /v1/admin/inbox')).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    fireEvent.click(screen.getByRole('button', { name: 'Open the review' }));
    await waitFor(() => expect(window.location.pathname).toBe('/inbox/reviews'));
    expect(window.location.search).toBe('?item=review-1');
  });

  it('done, its set since published: says so, opens the set, and asks the Inbox nothing', async () => {
    const { handlers } = generationApi({ ...doneRun, setState: 'published' });
    const api = startConsole(handlers, RUN, options);
    expect(await screen.findByText('The set was published.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open the review' })).toBeNull();
    const open = screen.getAllByRole('button', { name: 'Open set' });
    fireEvent.click(open[open.length - 1] as HTMLElement);
    await waitFor(() => expect(window.location.pathname).toBe('/content/sets'));
    expect(sent(api, 'GET /v1/admin/inbox')).toHaveLength(0);
  });

  it('working: an item on its first try shows try 1; cancel asks first, then stops it', async () => {
    const { state, handlers } = generationApi(workingRun);
    const api = startConsole(
      {
        ...handlers,
        [`POST ${GEN}/runs/${RUN_ID}/cancel`]: () => {
          state.run = cancelledRun;
          return { body: state.run };
        },
      },
      RUN,
      options,
    );
    const items = await screen.findByRole('table', { name: 'The run’s items' });
    const row = within(items).getByText('title-suggest').closest('[role="row"]') as HTMLElement;
    expect(within(row).getByText('Working')).toBeTruthy();
    expect(within(row).getByText('1')).toBeTruthy();
    expect(screen.getByText('1 of 2 items through checks and AI QA.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel run GR-7K2M4P' });
    expect(within(dialog).getByText(/What it has cost so far, \$0\.009/)).toBeTruthy();
    expect(sent(api, `POST ${GEN}/runs/${RUN_ID}/cancel`)).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel run' }));
    expect(await screen.findByText('Run GR-7K2M4P was cancelled.')).toBeTruthy();
    expect(sent(api, `POST ${GEN}/runs/${RUN_ID}/cancel`)).toHaveLength(1);
    // Cancelled: the item it never checked says so, and nothing is left to cancel.
    expect(await screen.findByText('Not checked')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel run' })).toBeNull();
  });

  it('opens its set and its items', async () => {
    startConsole(generationApi().handlers, RUN, options);
    fireEvent.click(await screen.findByRole('button', { name: 'Open set' }));
    await waitFor(() => expect(window.location.pathname).toBe('/content/sets'));
    expect(window.location.search).toBe(`?set=${RUN_SET}`);
  });

  it('says so when the run is not there, and goes back to the list', async () => {
    startConsole(
      { ...generationApi().handlers, [`GET ${GEN}/runs/${RUN_ID}`]: () => ({ status: 404 }) },
      RUN,
      options,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    // The page's Back, not the rail's entry of the same name.
    const back = screen
      .getAllByRole('button', { name: 'Runs' })
      .find((b) => !b.hasAttribute('aria-current'));
    fireEvent.click(back as HTMLElement);
    expect(await screen.findByRole('table', { name: 'Generation runs' })).toBeTruthy();
  });
});

describe('Provenance', () => {
  const ITEM = `/content/items?item=${EN}`;
  const published = { ...item, liveVersionId: V3, draftVersionId: null };

  it('opens from an item in one click: the run, profiles, QA and approver; then the run', async () => {
    const { state, handlers } = contentApi();
    state.item = published;
    startConsole(
      {
        ...handlers,
        ...generationApi().handlers,
        [`GET ${BASE}/items/${EN}`]: () => ({ body: state.item }),
        [`GET ${GEN}/provenance/${V3}`]: () => ({ body: provenance(V3, EN) }),
      },
      ITEM,
      options,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Where it came from' }));
    const sheet = await screen.findByRole('dialog', {
      name: 'Where “welcome” version 3 came from',
    });
    expect(await within(sheet).findByText('GR-7K2M4P')).toBeTruthy();
    expect(within(sheet).getByText('version 2, anthropic · claude-fixture')).toBeTruthy();
    expect(within(sheet).getByText('version 1, openai · gpt-fixture')).toBeTruthy();
    expect(within(sheet).getByText('Flagged')).toBeTruthy();
    expect(within(sheet).getByText('AI QA: still says notes sync offline.')).toBeTruthy();
    expect(
      within(sheet).getByText('Olivia Owner approved it flagged, after reading why it failed.'),
    ).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open the run' }));
    await waitFor(() => expect(window.location.pathname).toBe(LIST));
    expect(window.location.search).toBe(`?run=${RUN_ID}`);
  });

  it('is not offered without the generation feature', async () => {
    startConsole(contentApi().handlers, ITEM, tipOptions);
    expect(await screen.findByRole('button', { name: 'Edit draft' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Where it came from' })).toBeNull();
  });
});
