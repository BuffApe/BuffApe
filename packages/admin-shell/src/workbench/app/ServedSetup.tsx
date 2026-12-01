import type { StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useState } from 'react';
import { SetupPage } from '../studio/run/SetupPage.tsx';
import type { Platform } from '../studio/run/StoreIdSheet.tsx';
import type { ServerForm } from '../types.ts';
import { type StudioActions, studioRefusal } from './actions.ts';
import { setupProps } from './run.ts';

type PlatformRun = { platform: Platform; id: string; pending?: boolean; error?: string };

export function ServedSetup({
  state,
  server,
  actions,
}: {
  state: StudioState;
  server: ServerForm;
  actions: StudioActions;
}) {
  const t = useT();
  const [last, setLast] = useState<PlatformRun>();
  // A chat's platforms card chose these: read once, so a later visit to Setup opens nothing.
  const [wanted] = useState(() => actions.platformsWanted?.current);
  useEffect(() => {
    if (actions.platformsWanted) actions.platformsWanted.current = undefined;
  }, [actions.platformsWanted]);
  const { viewer, runs } = state;
  const canBuild = !viewer || viewer.rights === 'all' || viewer.rights.includes('build');
  const running = Object.entries(runs).some(
    ([id, run]) => /^(?:enable|disable):/.test(id) && run.state === 'running',
  );
  const runPlatform = async (platform: Platform, id: string) => {
    setLast({ platform, id, pending: true });
    try {
      const answer = await actions.run(id);
      const error =
        studioRefusal(answer) ??
        (answer === undefined ? t('studio.start.where.runFailed') : undefined);
      setLast({ platform, id, error });
    } catch {
      setLast({ platform, id, error: t('studio.start.where.runFailed') });
    }
  };
  // The ordinary studio poll follows accepted runs to completion and reads the platform facts
  // with the result. The first line is the refusal sentence from the runner's JSON.
  const result = last && !last.pending ? runs[last.id] : undefined;
  const error =
    last?.error ||
    (result?.state === 'failed' &&
      (result.output?.trim().split(/\r?\n/, 1)[0] || t('studio.start.where.runFailed')));
  const props = setupProps(state, server);
  const controllable = canBuild && !running && !last?.pending;
  return (
    <SetupPage
      {...props}
      onRun={actions.run}
      where={{
        ...props.where,
        wanted,
        refusal: last && error ? { platform: last.platform, text: error } : undefined,
        onEnable: controllable
          ? (platform, id) => void runPlatform(platform, `enable:${platform}:${id}`)
          : undefined,
        onDisable: controllable
          ? (platform) => void runPlatform(platform, `disable:${platform}`)
          : undefined,
      }}
    />
  );
}
