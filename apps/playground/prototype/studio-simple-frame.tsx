// The drawn studio frame for the simple draft: a quiet top bar (the product, a development-level chip,
// the settings gear), the loop's steps, the page, and the agent's panel. Wide, the three sit side by
// side; on a phone they are tabs. The rail has the loop's steps only: the machine's places and the
// policy paragraph moved into the gear. Views are props in, UI out; nothing here is wired.
import { useT } from '@buffcore/i18n/react';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Chip } from '../../../packages/admin-shell/src/components/Chip.tsx';
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { IconButton } from '../../../packages/admin-shell/src/components/IconButton.tsx';
import { Sheet } from '../../../packages/admin-shell/src/components/Sheet.tsx';
import { Tabs } from '../../../packages/admin-shell/src/components/Tabs.tsx';
import { useLayout } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { Pip, Row } from '../../../packages/admin-shell/src/workbench/studio/frame/railParts.tsx';
import {
  LOOP_STAGES,
  type LoopStage,
  SEALED_STAGES,
} from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import type { SimplePane } from './studio-simple-data.ts';
import { useSimpleT } from './studio-simple-words.ts';

const tap = () => {};
const Narrow = createContext(false);

/** Whether the frame is on a phone: menus become sheets there. */
export const useNarrow = () => useContext(Narrow);

/** A menu: a popover under its button when wide, a sheet on a phone. The caller sits it in a wrapper that is `position: relative`. */
export function Menu({
  title,
  onClose,
  children,
  end,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  end?: boolean;
}) {
  if (useNarrow()) {
    return (
      <Sheet title={title} onClose={onClose}>
        {children}
      </Sheet>
    );
  }
  return (
    <div
      role="menu"
      aria-label={title}
      style={{
        position: 'absolute',
        insetBlockStart: '100%',
        insetInlineEnd: end ? 0 : undefined,
        insetInlineStart: end ? undefined : 0,
        marginBlockStart: 'var(--space-1)',
        zIndex: 5,
        inlineSize: 'max-content',
        minInlineSize: 'var(--width-margin)',
        maxInlineSize: 'calc(var(--width-margin) * 1.4)',
        maxBlockSize: 'calc(100dvh - var(--space-20))',
        overflow: 'auto',
        boxSizing: 'border-box',
        padding: 'var(--space-3)',
        background: 'var(--surface-panel)',
        border: 'var(--border-width-hairline) solid var(--border-default)',
        borderRadius: 'var(--radius-overlay)',
        boxShadow: 'var(--shadow-overlay)',
        color: 'var(--text-body)',
      }}
    >
      {children}
    </div>
  );
}

interface TopBarProps {
  name: string;
  level: string;
  branch?: string;
  dark: boolean;
  gearOpen: boolean;
  narrow: boolean;
  /** The settings menu, when it is open. */
  menu?: ReactNode;
}

function TopBar({ name, level, branch, dark, gearOpen, narrow, menu }: TopBarProps) {
  const t = useT();
  const s = useSimpleT();
  return (
    <header
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-2) var(--space-4)',
        background: 'var(--surface-page)',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      {!narrow && (
        <strong
          style={{
            fontFamily: 'var(--font-display)',
            color: 'var(--text-strong)',
            letterSpacing: 'var(--tracking-tight)',
          }}
        >
          {t('studio.frame.title')}
        </strong>
      )}
      <Button variant="ghost" size="sm" iconEnd="chevron-down">
        <span translate="no">{name}</span>
      </Button>
      <Chip icon="sliders-horizontal" size="sm">
        <span title={s('simple.level.chip', { level })}>{level}</span>
      </Chip>
      {branch && !narrow && (
        <Chip icon="git-branch" size="sm" style={{ fontFamily: 'var(--font-mono)' }}>
          <span translate="no" title={s('simple.dev.branch')}>
            {branch}
          </span>
        </Chip>
      )}
      <span style={{ flex: 1 }} />
      <div style={{ position: 'relative' }}>
        <IconButton icon="settings" label={s('simple.settings')} pressed={gearOpen} onClick={tap} />
        {menu}
      </div>
      <IconButton icon={dark ? 'moon' : 'sun'} label={t('studio.frame.dark')} pressed={dark} />
      {!narrow && <IconButton icon="message-square" label={t('studio.frame.panel')} pressed />}
    </header>
  );
}

function Rail({ stage, block }: { stage: LoopStage; block?: boolean }) {
  const t = useT();
  return (
    <nav
      aria-label={t('studio.frame.rail.loop')}
      style={{
        boxSizing: 'border-box',
        height: '100%',
        width: block ? '100%' : 'var(--width-rail)',
        overflow: 'auto',
        padding: 'var(--space-3) var(--space-2)',
        background: 'var(--surface-page)',
        borderInlineEnd: block
          ? undefined
          : 'var(--border-width-hairline) solid var(--border-hairline)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
      }}
    >
      <ol
        style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-1)' }}
      >
        {LOOP_STAGES.map((id, n) => {
          const at = LOOP_STAGES.indexOf(stage);
          const label = t(`studio.frame.page.${id}`);
          return (
            <li key={id}>
              <Row on={id === stage} current="step" collapsed={false} label={label} onClick={tap}>
                <Pip n={n + 1} done={n < at} now={id === stage} />
                <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
                {SEALED_STAGES.includes(id) && (
                  <Icon
                    name="shield-check"
                    size="var(--icon-sm)"
                    label={t(n < at ? 'studio.frame.seal.done' : 'studio.frame.seal.todo')}
                  />
                )}
              </Row>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

interface FrameProps {
  stage: LoopStage;
  pane: SimplePane;
  /** The product's name, the level's name, and the branch when the developer view is on. */
  name: string;
  level: string;
  branch?: string;
  dark: boolean;
  gearOpen: boolean;
  menu?: ReactNode;
  page: ReactNode;
  panel: ReactNode;
}

export function SimpleFrame(props: FrameProps) {
  const { ref, layout } = useLayout();
  const t = useT();
  const narrow = layout === 'narrow';
  const [pane, setPane] = useState<'page' | 'loop' | 'agent'>(props.pane);
  const main = (
    <main
      id="studio-page"
      style={{
        minWidth: 0,
        minHeight: 0,
        height: '100%',
        overflow: 'auto',
        background: 'var(--surface-canvas)',
      }}
    >
      {props.page}
    </main>
  );
  return (
    <Narrow.Provider value={narrow}>
      <div
        ref={ref}
        style={{
          height: '100%',
          display: 'grid',
          gridTemplateRows: 'auto minmax(0, 1fr)',
          background: 'var(--surface-canvas)',
          color: 'var(--text-body)',
        }}
      >
        <TopBar
          name={props.name}
          level={props.level}
          branch={props.branch}
          dark={props.dark}
          gearOpen={props.gearOpen}
          narrow={narrow}
          menu={props.menu}
        />
        {narrow ? (
          <div style={{ display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', minHeight: 0 }}>
            <Tabs
              label={t('studio.frame.narrow')}
              value={pane}
              onChange={setPane}
              tabs={[
                ['page', t('studio.frame.narrow.page')],
                ['loop', t('studio.frame.narrow.loop')],
                ['agent', t('studio.frame.narrow.agent')],
              ]}
            />
            <div role="tabpanel" style={{ minHeight: 0, overflow: 'auto' }}>
              {pane === 'page' ? (
                main
              ) : pane === 'loop' ? (
                <Rail stage={props.stage} block />
              ) : (
                props.panel
              )}
            </div>
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              minHeight: 0,
              overflow: 'hidden',
              gridTemplateColumns:
                'var(--width-rail) minmax(0, 1fr) clamp(18rem, 30%, var(--width-margin))',
            }}
          >
            <Rail stage={props.stage} />
            {main}
            {props.panel}
          </div>
        )}
      </div>
    </Narrow.Provider>
  );
}
