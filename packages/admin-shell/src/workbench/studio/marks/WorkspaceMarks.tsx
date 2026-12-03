// Marking in the prototype workspace: the marks layer drawn over the device's screen (the
// workspace's overlay), the tool from the workspace's bar and keys, the place each mark is made on
// (the app, the device, the journey step or sample data shown), and showing a listed mark again.
import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useEffect, useMemo, useRef } from 'react';
import { pageMode } from '../frame/layout.ts';
import {
  useWorkspace,
  useWorkspaceStage,
  type WorkspaceSetup,
  type WorkspaceStage,
} from '../loop/workspace-state.tsx';
import { useToolKeys } from './MarkHint.tsx';
import { MarksLayer } from './MarksLayer.tsx';
import {
  type MarkPlace,
  type MarksPage,
  marks,
  useMarkSheet,
  useMarksPage,
  useShownMark,
} from './marks.ts';

/** The place the stage shows now, as a mark records it. */
export function stagePlace(stage: WorkspaceStage, start: string): MarkPlace {
  const { where } = stage;
  const turned = stage.device === 'tablet' && stage.orientation === 'landscape';
  return {
    app: stage.app,
    screen: where.screen || start,
    device: stage.device,
    ...(turned ? { orientation: 'landscape' as const } : {}),
    ...(where.journey !== undefined ? { journey: where.journey, step: where.step ?? 0 } : {}),
    ...(where.journey === undefined && where.data && where.data !== 'full'
      ? { data: where.data }
      : {}),
  };
}

/** The marks layer over the stage's screen, for the sheet `sheet`; nothing outside the stage. */
export function MarksOverlay({ sheet }: { sheet: string }) {
  const t = useT();
  const stage = useWorkspaceStage();
  const space = useWorkspace();
  useToolKeys(space.setTool, space.app === 'console');
  const screen = stage?.screen ?? null;
  const frame = useMemo(() => ({ current: screen }), [screen]);
  const shown = useShownMark();
  const latest = useRef({ stage, space });
  latest.current = { stage, space };
  useEffect(() => {
    if (!shown || shown.key !== sheet) return;
    const place = marks.sheet(sheet).marks.find((mark) => mark.id === shown.id)?.place;
    if (!place) return;
    const { stage, space } = latest.current;
    space.setApp(place.app ?? 'app');
    if (place.app === 'console')
      space.setConsole({ journey: place.journey, step: place.step ?? 0 });
    else stage?.show?.(place);
  }, [shown, sheet]);
  if (!stage) return null;
  return (
    <MarksLayer
      tool={stage.tool}
      sheet={sheet}
      place={stagePlace(stage, t('studio.marks.screen.start'))}
      frame={frame}
      partAt={stage.app === 'app' ? stage.partAt : undefined}
    />
  );
}

/**
 * What marking gives the workspace for a page (a change's version on view): the overlay and the
 * count of marks waiting, for the phone-wide foot bar's Changes. None without a version.
 */
export function useWorkspaceMarks(
  page: (Pick<MarksPage, 'change' | 'locale' | 'shoot'> & { version?: string }) | undefined,
): Pick<WorkspaceSetup, 'overlay' | 'changes'> | undefined {
  const version = page?.version;
  const key = page && version ? `${page.change}:${version}` : undefined;
  const mode = pageMode() === 'dark' ? 'dark' : 'light';
  useMarksPage(page && version && key ? { ...page, version, key, mode } : undefined);
  const count = useMarkSheet(key).marks.length;
  const overlay: ReactNode = useMemo(() => key && <MarksOverlay sheet={key} />, [key]);
  return useMemo(() => (key ? { overlay, changes: count } : undefined), [key, overlay, count]);
}
