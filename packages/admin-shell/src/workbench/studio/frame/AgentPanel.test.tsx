import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { builtPanelLines } from '../../../../../../apps/playground/prototype/studio-agent-lines.ts';
import { StudioDrawn } from '../../../../../../apps/playground/prototype/studio-drawn-view.tsx';
import { ICON_PATHS } from '../../../components/icons.ts';
import { panelFor } from '../../app/chat.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import type { StudioAgentPanel } from '../types.ts';
import { AgentPanel } from './AgentPanel.tsx';
import { type PanelMessage, panelLines, turnTime } from './panelLines.ts';

const read = (path: string, agent = 'Claude Code', refused = false): PanelMessage => ({
  from: 'system',
  text: `Read ${path}`,
  agent,
  tool: { verb: 'read', targets: [path], ...(refused ? { refused } : {}) },
});
const renderPanel = (messages: readonly PanelMessage[], locale = 'en') =>
  render(
    <LoopLocale locale={locale}>
      <AgentPanel where="this computer" agent={{ name: 'Claude Code', about: 'Plan', messages }} />
    </LoopLocale>,
  );

describe('the served agent panel lines', () => {
  // These lines are the agent's calls: they show with Details open.
  beforeEach(() => localStorage.setItem('ape.admin.studio.details', 'on'));
  afterEach(() => localStorage.clear());
  it('renders Markdown in the agent bubble while preserving personal line breaks literally', () => {
    const { container } = renderPanel([
      { from: 'you', text: 'First line\n\n**keep my words**' },
      {
        from: 'agent',
        text: '**Brief**\n\n- One\n- Two\n\n`plan/brief.md`\n\n```\n<script>literal</script>\n```',
        agent: 'Claude Code',
      },
    ]);
    expect(screen.getByText('Brief', { selector: 'strong' })).toBeTruthy();
    const mine = screen.getByText(/keep my words/);
    expect(mine.textContent).toBe('You: First line\n\n**keep my words**');
    expect(mine.style.whiteSpace).toBe('pre-wrap');
    expect(container.querySelector('pre code')?.textContent).toBe('<script>literal</script>');
    expect(container.querySelector('script')).toBeNull();
  });

  it('folds consecutive reads with all paths disclosed, separating authors and refused calls', () => {
    const messages = [
      read('one.ts'),
      read('two.ts'),
      read('three.ts', 'Claude Code', true),
      read('four.ts', 'Codex'),
      read('five.ts', 'Claude Code'),
    ];
    expect(panelLines(messages)).toHaveLength(4);
    expect(messages[0]?.tool?.targets).toEqual(['one.ts']);
    const { container } = renderPanel(messages);
    expect(screen.getByText('Read 2 files')).toBeTruthy();
    expect(container.querySelector('details li')?.textContent).toBe('one.ts');
    // The refused line, and the recovery notice that names the same reason.
    expect(screen.getAllByText('Not allowed in this step')).toHaveLength(2);
    const lock = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    lock.innerHTML = ICON_PATHS.lock;
    expect(
      Array.from(container.querySelectorAll('svg')).some(
        (icon) => icon.innerHTML === lock.innerHTML,
      ),
    ).toBe(true);
  });

  it.each(['en', 'es'])(
    'draws verbs, commands, unknown names and the measured end in %s',
    (locale) => {
      const messages = [
        ...builtPanelLines.tools,
        {
          from: 'system' as const,
          text: 'Tool: custom_tool',
          tool: { verb: 'other' as const, targets: ['custom_tool'] },
        },
        {
          from: 'system' as const,
          text: '',
          end: { seconds: 94, refused: 2 },
          agent: 'Claude Code',
        },
      ];
      renderPanel(messages, locale);
      expect(screen.getByText(locale === 'en' ? 'Read 6 files' : 'Leyó 6 archivos')).toBeTruthy();
      expect(screen.getByText('pnpm ape prototype snapshot --scene notes-list').tagName).toBe(
        'CODE',
      );
      expect(
        screen.getByText(locale === 'en' ? 'Tool: custom_tool' : 'Herramienta: custom_tool'),
      ).toBeTruthy();
      expect(screen.getByText(locale === 'en' ? 'Done in 2:05' : 'Hecho en 2:05')).toBeTruthy();
      expect(screen.getByText(/2 (calls refused|llamadas rechazadas)/)).toBeTruthy();
    },
  );

  it.each(['en', 'es'])(
    'names the outside setting and file with instructions before the JSON in %s',
    (locale) => {
      const { container } = renderPanel(builtPanelLines.permission, locale);
      expect(
        screen.getByText(
          locale === 'en'
            ? 'Needs your OK outside the studio'
            : 'Necesita tu permiso fuera del estudio',
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(/permissions.additionalDirectories.*\.claude\/settings.local.json/),
      ).toBeTruthy();
      const instructions = screen.getByText(
        locale === 'en' ? 'Add this, then try again:' : 'Añade esto y vuelve a intentarlo:',
      );
      const json = container.querySelector('pre') as HTMLPreElement;
      expect(
        instructions.compareDocumentPosition(json) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        screen.getByText(
          locale === 'en' ? /The studio doesn’t grant that/ : /El estudio no concede eso/,
        ),
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: /allow|grant/i })).toBeNull();
    },
  );

  it('renders an older plain system line and agent message without new metadata', () => {
    const { container } = renderPanel([
      { from: 'system', text: 'Codex took over from Claude Code.' },
      { from: 'agent', text: 'Updated the example.' },
    ]);
    expect(screen.getByLabelText('A note from the studio').textContent).toBe(
      'Codex took over from Claude Code.',
    );
    expect(screen.getByText('Updated the example.')).toBeTruthy();
    expect(container.querySelector('details')).toBeNull();
  });

  it('follows new lines until a scroll up, and resumes when the person returns to the end', () => {
    const messages: PanelMessage[] = [{ from: 'agent', text: 'First' }];
    const panel = (messages: PanelMessage[]) => (
      <LoopLocale>
        <AgentPanel
          where="this computer"
          agent={{ name: 'Claude Code', about: 'Plan', messages }}
        />
      </LoopLocale>
    );
    const { container, rerender } = render(panel(messages));
    const list = container.querySelector('ol') as HTMLOListElement;
    let height = 1000;
    Object.defineProperties(list, {
      scrollHeight: { get: () => height },
      clientHeight: { value: 100 },
    });
    const next = [...messages, { from: 'agent' as const, text: 'Second' }];
    rerender(panel(next));
    expect(list.scrollTop).toBe(1000);
    list.scrollTop = 100;
    fireEvent.scroll(list);
    height = 1200;
    rerender(panel([...next, { from: 'agent', text: 'Third' }]));
    expect(list.scrollTop).toBe(100);
    list.scrollTop = 1100;
    fireEvent.scroll(list);
    height = 1400;
    rerender(panel([...next, { from: 'agent', text: 'Fourth' }]));
    expect(list.scrollTop).toBe(1400);
  });

  it.each(['markdown', 'tools', 'refused', 'permission'] as const)(
    'uses the served panel in the built %s scene',
    (look) => {
      const { container } = render(
        <LoopLocale>
          {look === 'markdown' ? (
            <StudioDrawn panelLook="markdown" />
          ) : (
            <StudioDrawn builtPanel={builtPanelLines[look]} />
          )}
        </LoopLocale>,
      );
      expect(container.querySelector('aside ol')).toBeTruthy();
      expect(screen.getByText(/Done in/)).toBeTruthy();
    },
  );

  it('reads the built panel’s sample lines directly from its props', () => {
    render(
      <LoopLocale>
        <StudioDrawn builtPanel={[{ from: 'agent', text: 'Words supplied by the scene.' }]} />
      </LoopLocale>,
    );
    expect(screen.getByText('Words supplied by the scene.')).toBeTruthy();
    expect(screen.queryByText(/Prototype v1 is ready/)).toBeNull();
  });

  it('formats seconds and clock time through Intl', () => {
    expect(turnTime(46, 'en')).toBe('46 sec');
    expect(turnTime(125, 'en')).toBe('2:05');
    expect(turnTime(3605, 'es')).toBe('60:05');
  });
});

function stateWithChat(): StudioState & { chat: Chat } {
  const state = loopFacts();
  return {
    ...state,
    chat: {
      id: 'plan',
      title: 'plan',
      page: 'plan',
      work: 'planning',
      agent: 'codex',
      state: 'idle',
      messages: [
        { from: 'agent', text: 'I wrote this.', agent: 'claude', at: '2026-11-06T12:00:00Z' },
        { from: 'agent', text: 'I continued.', agent: 'codex', at: '2026-11-06T12:01:00Z' },
        {
          from: 'system',
          text: 'Read file',
          agent: 'claude',
          at: '2026-11-06T12:02:00Z',
          tool: { verb: 'read', targets: ['plan/brief.md'] },
        },
      ],
    },
  };
}

it('uses the chat display name and keeps each recorded author when the agent changes', () => {
  const state = stateWithChat();
  const panel: StudioAgentPanel = panelFor(state, 'plan');
  expect(panel.name).toBe('Codex');
  expect(panel.messages).toMatchObject([
    { agent: 'Claude Code' },
    { agent: 'Codex' },
    { agent: 'Claude Code', tool: { verb: 'read' } },
  ]);
  render(
    <LoopLocale>
      <AgentPanel agent={panel} where="this computer" />
    </LoopLocale>,
  );
  expect(screen.getByText('Claude Code')).toBeTruthy();
  state.chat.agent = 'opencode';
  expect(panelFor(state, 'plan').messages[0]).toMatchObject({ agent: 'Claude Code' });
});

it('no longer adds a same-agent warning line to the Agents page chat', () => {
  const state = loopFacts();
  state.agents.file = { default: 'claude', work: {}, level: 'guide' };
  const panel = panelFor(state, 'agents');
  expect(panel.messages.some((message) => message.warn)).toBe(false);
});

it('still shows a warning system message as an alert, in plain words', () => {
  const panel = panelFor(loopFacts(), 'agents');
  render(
    <LoopLocale>
      <AgentPanel
        agent={{
          ...panel,
          messages: [{ from: 'system', text: 'Check this before you go on.', warn: true }],
        }}
        where="this computer"
      />
    </LoopLocale>,
  );
  expect(screen.getByText('Check this before you go on.')).toBeTruthy();
  expect(screen.getByRole('alert')).toBeTruthy();
});
