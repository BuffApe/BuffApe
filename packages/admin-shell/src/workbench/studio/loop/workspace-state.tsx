// The prototype workspace's own choices: which app is shown, which tool a click uses, and where the
// console's journey is. They live above the framed app, so the app coming up or a step changing
// never resets them, and switching apps keeps each app's step.
//
// For marking (built on top of this): `useWorkspaceStage()` gives the chosen tool and the device's
// screen while the stage is drawn, and `WorkspaceSetup.overlay` is drawn over that screen.
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import type { PrototypePart } from './prototype-part.ts';
import type { ProtoView } from './protoView.ts';

export type WorkspaceTool = 'select' | 'comment' | 'draw' | 'area';
export type WorkspaceApp = 'app' | 'console';
export const WORKSPACE_TOOLS: readonly WorkspaceTool[] = ['select', 'comment', 'draw', 'area'];
export type WorkspaceScreen = { scene: string; label: string };

/** What the page gives the workspace: where the console runs, the listed screens, the overlay. */
export interface WorkspaceSetup {
  /** The console's own address (the stack's admin); none when it is not known. */
  consoleUrl?: string;
  /** The customer app's address, for its screens' links. */
  appUrl?: string;
  screens?: { app: readonly WorkspaceScreen[]; console: readonly WorkspaceScreen[] };
  /** Drawn over the device's screen, in screen pixels (see `WorkspaceStage`). */
  overlay?: ReactNode;
  /** How many marks wait to be sent; the phone-wide foot bar's Changes shows it. */
  changes?: number;
  /** The tool, when the page holds it; otherwise the workspace keeps its own (Select first). */
  tool?: WorkspaceTool;
  onTool?: (tool: WorkspaceTool) => void;
  /** What stands in for the live console (a drawn scene); none frames the console at its address. */
  console?: ReactNode;
}

/** Where a workspace starts (a drawn scene's moment); a person starts on the customer app. */
export type WorkspaceStart = Partial<Pick<WorkspaceState, 'app' | 'tool' | 'console'>>;

export interface WorkspaceState {
  app: WorkspaceApp;
  tool: WorkspaceTool;
  /** The console's open journey (a plan id) and its step from 0; the person follows it by hand. */
  console: { journey?: string; step: number };
  /** The console has been shown once, so its frame stays loaded from then on. */
  consoleShown: boolean;
  setup: WorkspaceSetup;
  setApp: (app: WorkspaceApp) => void;
  setTool: (tool: WorkspaceTool) => void;
  setConsole: (console: { journey?: string; step: number }) => void;
}

const StateContext = createContext<WorkspaceState | undefined>(undefined);

function useWorkspaceValue(setup: WorkspaceSetup, start: WorkspaceStart = {}): WorkspaceState {
  const [app, setShown] = useState<WorkspaceApp>(start.app ?? 'app');
  const [consoleShown, setConsoleShown] = useState(false);
  const [ownTool, setOwnTool] = useState<WorkspaceTool>(start.tool ?? 'select');
  const [console, setConsole] = useState(start.console ?? { step: 0 });
  // Marking is on the customer app: the console is not pictured yet, so a click there selects.
  const tool = app === 'console' ? 'select' : (setup.tool ?? ownTool);
  const { onTool } = setup;
  return useMemo(
    () => ({
      app,
      tool,
      console,
      consoleShown: consoleShown || app === 'console',
      setup,
      setApp: (next: WorkspaceApp) => {
        if (next === 'console') setConsoleShown(true);
        setShown(next);
      },
      setTool: (next: WorkspaceTool) => {
        setOwnTool(next);
        onTool?.(next);
      },
      setConsole,
    }),
    [app, tool, console, consoleShown, setup, onTool],
  );
}

/** Holds the workspace's choices for everything inside it (the page's preview). */
export function PrototypeWorkspace({
  setup,
  start,
  children,
}: {
  setup: WorkspaceSetup;
  start?: WorkspaceStart;
  children: ReactNode;
}) {
  const value = useWorkspaceValue(setup, start);
  return <StateContext.Provider value={value}>{children}</StateContext.Provider>;
}

const NO_SETUP: WorkspaceSetup = {};
/** The workspace's choices: the page's, or (a preview drawn on its own) a set of its own. */
export function useWorkspace(): WorkspaceState {
  const own = useWorkspaceValue(NO_SETUP);
  return useContext(StateContext) ?? own;
}

/**
 * The device stage, for what draws over it (marking). `screen` is the element the shown app fills,
 * at the device's own size in CSS pixels and drawn at `zoom` (1 on a phone-wide studio's bare
 * screen); the overlay sits over it in screen pixels, so an app point is a screen point / zoom.
 * The framed app is the `iframe` inside `screen`. `where` says what the shown app is showing.
 */
export interface WorkspaceStage {
  tool: WorkspaceTool;
  app: WorkspaceApp;
  device: NonNullable<ProtoView['device']>;
  orientation: NonNullable<ProtoView['orientation']>;
  screen: HTMLElement | null;
  zoom: number;
  /** `data`: the sample data shown, when no journey plays on the customer app. */
  where: { journey?: string; step?: number; screen: string; data?: string };
  /** The running customer app's part at a point of its page (a name, a box, its scroll). */
  partAt?: (x: number, y: number) => Promise<PrototypePart | undefined>;
  /** Shows the customer app at this device, journey step or sample data again. */
  show?: (place: StageShow) => void;
}

/** What `WorkspaceStage.show` takes: a marked place of the customer app. */
export interface StageShow {
  device: NonNullable<ProtoView['device']>;
  orientation?: 'landscape';
  journey?: string;
  step?: number;
  data?: string;
}

export const WorkspaceStageContext = createContext<WorkspaceStage | undefined>(undefined);
/** The stage while it is drawn; undefined outside it. */
export const useWorkspaceStage = () => useContext(WorkspaceStageContext);
