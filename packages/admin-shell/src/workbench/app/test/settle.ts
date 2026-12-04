import { getConfig } from '@testing-library/react';

/**
 * Run `work` and let its promises and React's renders settle, the way waitFor does: in place of
 * `await act(async () => work())` whenever a studio that polls every few ms is mounted.
 *
 * act returns only once React has no work left. On a slow machine every render outlasts the poll
 * interval, so each pass finds a new poll's update and act never returns: the test times out.
 * Here React renders on its own scheduler, as in a browser, and the test reads the page after.
 */
export function settle(work: () => unknown = () => {}): Promise<void> {
  return getConfig().asyncWrapper(async () => {
    await work();
    await new Promise<void>((done) => setTimeout(done, 0));
  });
}
