import type { StudioState } from '@buffcore/contracts/workbench';
import type { ControlledAgent, TurnControls } from '../studio/frame/panelControls.ts';
import type { StudioPage } from '../studio/types.ts';
import type { StudioActions } from './actions.ts';

/**
 * The chat's two cards: "Allow this folder" for a person with the settings right (the server
 * checks it again and reads the folder from the chat), and the platforms card, which only opens
 * Setup with the chosen switches; and the agent's permission card, when the turn waits on one.
 */
export function withPanelCards(
  agent: ControlledAgent,
  state: StudioState,
  chat: string,
  actions: StudioActions,
  onGo: (page: StudioPage) => void,
  wanted: NonNullable<StudioActions['platformsWanted']>,
  ask?: TurnControls['ask'],
): ControlledAgent {
  actions.platformsWanted = wanted;
  const rights = state.viewer?.rights;
  const settings = !rights || rights === 'all' || rights.includes('settings');
  const allow = actions.allowFolder;
  const platforms = state.platforms && {
    ios: state.platforms.ios.on,
    android: state.platforms.android.on,
  };
  return {
    ...agent,
    turn: {
      ...agent.turn,
      ...(settings && allow && chat ? { onAllowFolder: (at: number) => allow(chat, at) } : {}),
      ...(platforms ? { platforms } : {}),
      ...(ask ? { ask } : {}),
      onPlatforms: (choice) => {
        // An absent choice (unknown platforms) opens Setup with nothing chosen.
        wanted.current = choice;
        onGo('setup');
      },
    },
  };
}
