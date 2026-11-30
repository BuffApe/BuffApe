import type { StudioState } from '@buffcore/contracts/workbench';
import type { DevServerFacts } from '../studio/run/DevServerPage.tsx';
import type { DevicesSample, ReleasesSample, SetupSample } from '../studio/run/types.ts';
import type { WhereItRunsProps } from '../studio/run/WhereItRuns.tsx';
import type { ServerForm } from '../types.ts';
import type { StudioAnswer } from './useStudio.ts';

/** Only build targets are known; there is no device discovery or LAN address yet. */
export function devicesProps(state: StudioState): DevicesSample {
  return {
    lan: '',
    runs: state.runs,
    classes: [
      {
        id: 'mobile',
        rows: [
          { key: 'androidEmulator', target: 'android' },
          { key: 'iphoneSim', target: 'ios' },
        ],
      },
      { id: 'desktop', rows: [{ key: 'thisBrowser', target: 'web' }] },
    ],
  };
}

/**
 * The runner reports command results; the server's one release fact carries main's commit and
 * its commit-bound proof, which is also the snapshot's: the post-merge run reads `failed` for
 * missing, stale or locked proof too, so it cannot say whether the snapshot itself failed.
 * A missing fact (an older server) leaves the checks unknown.
 */
export const releaseProps = (state: StudioState) => {
  const fact = state.release;
  return {
    runs: state.runs,
    ...(fact
      ? {
          main: fact.commit,
          required: fact.required,
          checks: { commit: fact.commit, state: fact.state },
          snapshot: { commit: fact.commit, state: fact.state },
        }
      : {}),
  };
};

export function releasesProps(state: StudioState): ReleasesSample {
  return { live: '', servers: [], stores: [], history: [], runs: state.runs };
}

/** Setup probes are not implemented; backups still use the existing command runner. */
export function setupProps(
  state: StudioState,
  server?: ServerForm,
): { setup: SetupSample; runs: StudioState['runs']; where: WhereItRunsProps } {
  return {
    setup: { host: '', file: '', testedDay: '', items: [] },
    runs: state.runs,
    where: {
      name: state.product.name,
      platforms: state.platforms,
      domain: server?.addressKind === 'domain' ? server.address : undefined,
    },
  };
}

/** Docker comes from Compose, separately from the HTTP probes; uptime is still unknown. */
export function devProps(state: StudioAnswer): DevServerFacts {
  const { docker } = state.stack;
  // Containers down are only a fault while the dev server runs or starts.
  const down = state.stack.state === 'stopped' ? 'stopped' : 'stuck';
  return {
    docker: docker === 'up' ? 'ok' : docker === 'down' ? down : 'unknown',
    earlierStart: state.stack.earlierStart,
    unconfirmed: state.stackUnconfirmed,
    state: state.stack.state,
    output: state.stack.output,
    runs: state.runs,
    processes: ['app', 'admin', 'api'].map((key) => ({
      name: key,
      how: '',
      port: state.stack[key as 'app' | 'admin' | 'api'],
      state: state.stack.answers
        ? state.stack.answers[key as 'app' | 'admin' | 'api']
          ? 'running'
          : 'stopped'
        : state.stack.state,
    })),
    scenarios: state.seeds,
    scenario: '',
    hours: 0,
  };
}
