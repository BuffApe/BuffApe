import type { FoundAgent, StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import {
  AgentSetupSheet,
  type AvailabilityCheck,
  type SetupNeed,
} from '../studio/loop/AgentAvailabilityView.tsx';
import { AgentsPage } from '../studio/loop/AgentsPage.tsx';
import type { StudioActions } from './actions.ts';
import { agentRows, footLine, roleRows } from './agents.ts';

// Discovery can run a version probe and a sign-in probe, each with a 10 s server limit.
const CHECK_LIMIT = 30_000;

export function ServedAgents({ state, actions }: { state: StudioState; actions: StudioActions }) {
  const t = useT();
  const [setup, setSetup] = useState<{ agent: string; need: SetupNeed }>();
  const [check, setCheck] = useState<AvailabilityCheck>('idle');
  const probe = useRef<{
    controller: AbortController;
    result: Promise<FoundAgent[] | undefined>;
  }>(undefined);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      probe.current?.controller.abort();
    };
  }, []);
  const agents = agentRows(state);
  const blocked = check === 'pending';
  const open = setup && agents.find((agent) => agent.id === setup.agent);
  const discover = () => {
    if (!actions.checkAgents) return;
    if (probe.current) return probe.current.result;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CHECK_LIMIT);
    const aborted = new Promise<undefined>((resolve) => {
      controller.signal.addEventListener('abort', () => resolve(undefined), { once: true });
    });
    const result = Promise.race([actions.checkAgents(controller.signal), aborted])
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timeout);
        probe.current = undefined;
      });
    probe.current = { controller, result };
    return result;
  };
  const recheck = async () => {
    if (busy.current || !actions.checkAgents || !setup) return;
    busy.current = true;
    setCheck('pending');
    try {
      const next = await discover();
      if (!mounted.current) return;
      if (!next) setCheck('failed');
      else if (next.some((agent) => agent.id === setup.agent && agent.state === 'ready')) {
        setSetup(undefined);
        setCheck('idle');
      } else setCheck('notYet');
    } finally {
      busy.current = false;
    }
  };
  return (
    <>
      <AgentsPage
        review={{
          on: state.agents.file?.review !== false,
          onChange: blocked ? undefined : actions.fresh?.setting,
        }}
        onChoose={() => {
          if (agents.some((agent) => agent.state === 'missing')) void discover();
        }}
        onHelp={(agent, need) => {
          setCheck('idle');
          setSetup({ agent, need });
        }}
        sample={{
          product: { ...state.product, agent: footLine(state, t) },
          agents,
          roles: roleRows(state),
          contained: state.contained,
        }}
        onSet={
          blocked
            ? undefined
            : (role, agent) => {
                if (
                  agent &&
                  !agents.some(
                    (entry) =>
                      entry.id === agent && (entry.state === 'ready' || entry.state === 'signin'),
                  )
                )
                  return;
                if (role === 'loop') {
                  if (!agent) return;
                  actions.setAgents({ role, agent });
                } else actions.setAgents({ role, agent: agent ?? null });
                void discover();
              }
        }
      />
      {setup && open && (
        <AgentSetupSheet
          agent={open}
          need={setup.need}
          check={check}
          onCheck={actions.checkAgents ? () => void recheck() : undefined}
          onClose={() => {
            setSetup(undefined);
            setCheck('idle');
          }}
        />
      )}
    </>
  );
}
