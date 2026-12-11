import {
  type AgentId,
  agentRow,
  type FoundAgent,
  type StudioState,
  WORK,
  type Work,
} from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import { AgentAddWarning } from '../studio/loop/AgentAddWarning.tsx';
import {
  AgentSetupSheet,
  type AvailabilityCheck,
  type SetupNeed,
} from '../studio/loop/AgentAvailabilityView.tsx';
import { AgentsPage } from '../studio/loop/AgentsPage.tsx';
import type { StudioActions } from './actions.ts';
import { agentRows, footLine, roleRows } from './agents.ts';
import { useReviewSave } from './review-save.ts';

// Discovery can run a version probe and a sign-in probe, each with a 10 s server limit.
const CHECK_LIMIT = 30_000;

export function ServedAgents({ state, actions }: { state: StudioState; actions: StudioActions }) {
  const t = useT();
  const [setup, setSetup] = useState<{ agent: string; need: SetupNeed }>();
  const [check, setCheck] = useState<AvailabilityCheck>('idle');
  const [warn, setWarn] = useState<AgentId>();
  // The jobs the last removed agent held: the save puts them back to the default.
  const [reset, setReset] = useState<readonly Work[]>([]);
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
  const review = useReviewSave(state.agents.file?.review !== false, actions.fresh?.setting);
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
  const add = (agent: AgentId, on: boolean) => {
    const held = on ? [] : WORK.filter((work) => state.agents.file?.work[work] === agent);
    setReset([]);
    void discover();
    // The note says what the server did, so it waits for the save; so does the pressed button.
    return actions.setAgents({ role: 'added', agent, on }).then((saved) => {
      if (saved && mounted.current) setReset(held);
    });
  };
  return (
    <>
      <AgentsPage
        reset={reset}
        onAdd={
          blocked
            ? undefined
            : (agent, on) => {
                // One that may act without asking is added only after its warning.
                if (on && agentRow(agent).asks === 'unreliably') setWarn(agent);
                else return add(agent, on);
              }
        }
        review={{
          ...review,
          onChange: blocked || !review.onChange ? undefined : (on) => void review.onChange?.(on),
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
                if (role === 'loop' && !agent) return;
                void discover();
                // The pressed button stays busy until the save is answered and read.
                if (role !== 'loop') return actions.setAgents({ role, agent: agent ?? null });
                if (agent) return actions.setAgents({ role, agent });
              }
        }
      />
      {warn && (
        <AgentAddWarning
          name={agentRow(warn).name}
          // The confirm stays busy until the save is answered, as the other Add does; then it closes.
          onOk={() => add(warn, true).finally(() => setWarn(undefined))}
          onCancel={() => setWarn(undefined)}
        />
      )}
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
