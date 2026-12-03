import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useState } from 'react';
import type { StudioFrameProps, StudioPage } from '../studio/types.ts';
import type { StudioActions } from './actions.ts';
import { footLine } from './agents.ts';
import { BUILT_PLACES } from './built-places.ts';
import { panelFor } from './chat.ts';
import { railStage } from './loop-stage.ts';
import { addressPath } from './scene-address.ts';

export { BUILT_PLACES } from './built-places.ts';

export function useStudioTitle(name?: string) {
  const t = useT();
  useEffect(() => {
    if (name) document.title = t('studio.frame.documentTitle', { name });
  }, [name, t]);
}

export interface StudioUi {
  page: StudioPage;
  dark: boolean;
  panelOpen: boolean;
  onGo: (page: StudioPage) => void;
  onDark: () => void;
  onPanel: () => void;
  actions: Pick<StudioActions, 'level'>;
  t: T;
  chat?: Chat;
  onSend?: (text: string) => unknown;
}

function addressedPage(): StudioPage | null {
  if (typeof window === 'undefined') return null;
  const path = addressPath(window.location.hash);
  return BUILT_PLACES.find((page) => path === `#/${page}`) ?? null;
}

/** The address wins; a first visit opens the loop's current step once facts arrive. */
export function useStudioPage(state: StudioState | null) {
  const [chosen, setChosen] = useState(addressedPage);
  const latest = state?.work?.autopilot?.at(-1);
  const restored = latest && (latest.step === 'merge' ? 'work' : latest.step);
  const page = chosen ?? restored ?? (state ? railStage(state) : 'brief');
  useEffect(() => {
    if ((!state?.plan && !restored) || chosen) return;
    // A page the person chose meanwhile (a click before this effect ran) is never overridden.
    setChosen((current) => current ?? page);
    if (!addressedPage()) window.history.replaceState(null, '', `#/${page}`);
  }, [state?.plan, restored, chosen, page]);
  useEffect(() => {
    const read = () => setChosen(addressedPage());
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const onGo = (next: StudioPage) => {
    if (addressPath(window.location.hash) !== `#/${next}`)
      window.history.pushState(null, '', `#/${next}`);
    setChosen(next);
  };
  return { page, onGo };
}

function composerHint(ui: StudioUi): string {
  const chat = ui.chat;
  return chat?.change && ['coding', 'tests', 'validation', 'fixes'].includes(chat.work)
    ? ui.t('studio.frame.panel.hintChange', { change: chat.change })
    : ui.t('studio.frame.panel.hintLoop');
}

/** Facts and local choices in, approved frame props out. No sample product or conversation. */
export function frameProps(state: StudioState, ui: StudioUi): Omit<StudioFrameProps, 'children'> {
  const level = state.agents.file?.level ?? 'guide';
  return {
    onSend: ui.onSend,
    product: {
      ...state.product,
      agent: footLine(state, ui.t),
      ...(state.hostLaunched ? { hostLaunched: true } : {}),
    },
    level,
    onLevel: (value) => ui.actions.level(value),
    rail: { form: 'loop', stage: 'brief' },
    page: ui.page,
    places: BUILT_PLACES,
    onGo: ui.onGo,
    dark: ui.dark,
    onDark: ui.onDark,
    panelOpen: ui.panelOpen,
    onPanel: ui.onPanel,
    agent: {
      ...panelFor({ ...state, chat: ui.chat }, ui.page, ui.chat?.change, ui.t),
      running: ui.chat?.state === 'running',
      note: composerHint(ui),
    },
    appUrl: state.appUrl,
    ...(state.plan ? { rail: { form: 'loop' as const, stage: railStage(state) } } : {}),
  };
}
