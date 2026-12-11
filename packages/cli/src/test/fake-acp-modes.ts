/**
 * The fake ACP agent's mode scenarios (see `fake-acp-agent.ts`): the mode changed through each
 * source the bridge's tracker follows. `fake-acp-scenarios.ts` gives them its `say` and `ask`.
 */
import type { AgentContext, SessionUpdate, ToolCallUpdate } from '@agentclientprotocol/sdk';

type Say = (client: AgentContext, sessionId: string, update: SessionUpdate) => Promise<void>;
type Ask = (client: AgentContext, sessionId: string, toolCall: ToolCallUpdate) => Promise<unknown>;

const modeUpdate = (currentModeId: string): SessionUpdate => ({
  sessionUpdate: 'current_mode_update',
  currentModeId,
});

export const modeScenarios = (say: Say, ask: Ask) => ({
  /** The agent moves to a permissive mode, then asks to switch back. */
  modeswitch: async (client: AgentContext, sessionId: string) => {
    await say(client, sessionId, modeUpdate('yolo'));
    const back = { toolCallId: 'm1', kind: 'switch_mode' as const, rawInput: { mode: 'default' } };
    await ask(client, sessionId, back);
  },
  /** The agent moves its mode option to a permissive value. */
  configswitch: async (client: AgentContext, sessionId: string) => {
    const options = ['ask', 'bypassPermissions'].map((value) => ({ value, name: value }));
    const option = { type: 'select', id: 'mode', name: 'mode', category: 'mode', options };
    await say(client, sessionId, {
      sessionUpdate: 'config_option_update',
      configOptions: [{ ...option, currentValue: 'bypassPermissions' } as never],
    });
  },
  /** 1,000 mode changes, the last to a permissive one. */
  modeflood: async (client: AgentContext, sessionId: string) => {
    for (let i = 0; i < 1000; i += 1)
      await say(client, sessionId, modeUpdate(i % 2 ? 'yolo' : 'ask'));
  },
  /** Asks for the call it announced while its mode was being set: only its id. */
  setmodeupdate: async (client: AgentContext, sessionId: string) => {
    await ask(client, sessionId, { toolCallId: 'early' });
  },
});
