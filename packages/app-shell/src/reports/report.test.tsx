import { listReportCategories, sendReport } from '@buffcore/contracts/inbox';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Answer, refusal, routeApi, showScreen } from '../../test/route-api.tsx';
import { SettingsScreen } from '../Settings.tsx';
import { configureThemes } from '../themes.ts';
import { useReportProblem } from './report-problem.tsx';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const button = (name: string) => screen.getByRole('button', { name });
const sent = { body: { id: '01928c6e-0000-7000-8000-00000000f001', displayId: 'R-1' } };

function setup(categories: string[], send: () => Answer = () => sent) {
  const api = routeApi([
    [listReportCategories, () => ({ body: { categories } })],
    [sendReport, send],
  ]);
  return api;
}

const type = (text: string) =>
  fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: text } });

describe('Report a problem', () => {
  it('from Settings: sends what happened in the one category, then thanks', async () => {
    const api = setup(['problem']);
    showScreen(api, <SettingsScreen />);
    fireEvent.click(await screen.findByRole('button', { name: /Report a problem/ }));
    await screen.findByLabelText('What happened?');
    // One category: nothing to choose.
    expect(screen.queryByText('What is it about?')).toBeNull();
    const send = button('Send');
    expect(send.getAttribute('aria-disabled')).toBe('true');
    type('The tip of the day shows twice.');
    await waitFor(() => expect(button('Send').getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(button('Send'));
    expect(await screen.findByText(/We got your report/)).toBeTruthy();
    expect(api.called(sendReport)[0]?.body).toEqual({
      category: 'problem',
      text: 'The tip of the day shows twice.',
    });
    fireEvent.click(button('Done'));
    await waitFor(() => expect(screen.queryByText(/We got your report/)).toBeNull());
  });

  it("offers the product's categories, and says when the hour's reports are used up", async () => {
    const api = setup(['problem', 'felt_wrong'], () => refusal(429, 'too_many_reports'));
    function Lesson() {
      const report = useReportProblem();
      return (
        <button type="button" onClick={() => report('session:s-1')}>
          About this lesson
        </button>
      );
    }
    showScreen(api, <Lesson />);
    fireEvent.click(await screen.findByText('About this lesson'));
    expect(await screen.findByText('What is it about?')).toBeTruthy();
    fireEvent.click(screen.getByText('shell.reports.category.felt_wrong'));
    type('Something felt wrong.');
    await waitFor(() => expect(button('Send').getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(button('Send'));
    expect(await screen.findByText(/already sent 5 reports this hour/)).toBeTruthy();
    expect(api.called(sendReport)[0]?.body).toEqual({
      category: 'felt_wrong',
      text: 'Something felt wrong.',
      ref: 'session:s-1',
    });
  });

  it('says it didn’t send when the server fails', async () => {
    const api = setup(['problem'], () => refusal(500, 'internal'));
    showScreen(api, <SettingsScreen />);
    fireEvent.click(await screen.findByRole('button', { name: /Report a problem/ }));
    type('It broke.');
    await waitFor(() => expect(button('Send').getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(button('Send'));
    expect(await screen.findByText(/Your report didn't send/)).toBeTruthy();
    fireEvent.click(button('Cancel'));
    await waitFor(() => expect(screen.queryByLabelText('What happened?')).toBeNull());
  });

  it('is only for screens inside the shell', () => {
    function Outside() {
      useReportProblem();
      return null;
    }
    expect(() => render(<Outside />)).toThrow(/inside <AppShell>/);
  });
});
