import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider, useT } from '@buffcore/i18n/react';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { adminCatalog } from '../../../i18n/index.ts';
import { PageLook } from '../../../prototype/PageLook.tsx';
import { workbenchCatalog } from '../../catalog.ts';
import type { ControlledAgent } from '../../studio/frame/panelControls.ts';
import { StudioFrame } from '../../studio/frame/StudioFrame.tsx';
import { studioCatalog } from '../../studio/i18n/index.ts';
import type { StudioPage } from '../../studio/types.ts';
import { theme } from '../../theme.ts';
import type { StudioActions } from '../actions.ts';
import { frameProps } from '../frame.ts';
import { StudioPages } from '../pages.tsx';
import { prototypeHomeRead } from '../prototype-home.ts';

declare global {
  interface Window {
    pr1Facts: StudioState;
    pr1Update: (patch: Partial<StudioState>) => void;
    pr1Writes: string[];
    pr1FocusAgent: () => void;
  }
}
const query = new URLSearchParams(location.search);
const locale = query.get('locale') ?? 'en';
const mode = query.get('mode') ?? 'light';
const translator = createI18n({
  catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
  locale,
  pseudo: true,
});
function Fixture() {
  const t = useT();
  const [state, update] = useState(window.pr1Facts);
  const [page, go] = useState<StudioPage>('prototype');
  const [panelOpen, setPanelOpen] = useState(true);
  const [focus, setFocus] = useState(0);
  const [draft, setDraft] = useState('');
  window.pr1Update = (patch) => update((current) => ({ ...current, ...patch }));
  window.pr1FocusAgent = () => setFocus((current) => current + 1);
  window.pr1Writes ??= [];
  const actions = useMemo(
    () =>
      ({
        prototypeHome: prototypeHomeRead(fetch, { 'x-ape-token': 'pr1-fixture-token' }),
        prototypeScenes: async () => ({ ok: true as const, scenes: [] }),
        snapshot: async () => ({
          status: query.has('failedSnapshot') ? ('failed' as const) : ('idle' as const),
          source: { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: false },
          problems: [
            { path: 'prototype/scenes.ts', line: 16, message: 'The note text overflows.' },
          ],
        }),
        go,
        run: (id: string) => {
          window.pr1Writes.push(id);
        },
        approvePrototype: () => {
          window.pr1Writes.push('approve');
        },
        stack: () =>
          update((current) => ({ ...current, stack: { ...current.stack, state: 'running' } })),
        level: () => {},
        save: async () => ({ ok: false }),
        send: async () => false,
        newChat: async () => undefined,
        stop: async () => undefined,
        setAgents: async () => true,
        merge: async () => {},
        removeWorktree: async () => {},
      }) satisfies StudioActions,
    [],
  );
  const frame = frameProps(state, {
    page,
    onGo: go,
    panelOpen,
    onPanel: () => setPanelOpen((open) => !open),
    dark: mode === 'dark',
    onDark: () => {},
    actions,
    t,
  });
  const agent: ControlledAgent = focus
    ? { ...frame.agent, turn: { composer: { value: draft, onChange: setDraft, focus } } }
    : frame.agent;
  return (
    <>
      <PageLook theme={theme} mode={mode} locale={locale} />
      <div style={{ height: '100dvh' }}>
        <StudioFrame {...frame} agent={agent}>
          <StudioPages state={state} page={page} actions={actions} />
        </StudioFrame>
      </div>
    </>
  );
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing fixture root');
createRoot(root).render(
  <I18nProvider translator={translator}>
    <Fixture />
  </I18nProvider>,
);
