// The version notice's container (C3): reads the studio's server, holds whether the sheet is open,
// and gives the chip, the security line and the Settings switch what they show. Outside it (a
// drawn scene, a product console) they draw nothing.
import type { VersionAnswer, VersionBody } from '@buffcore/contracts/workbench';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { updateNotice } from './usage-api.ts';
import { VersionSheet } from './VersionSheet.tsx';
import type { VersionActions } from './version-actions.ts';

export interface VersionWiring {
  answer?: VersionAnswer;
  open: () => void;
  act: (body: VersionBody) => void;
}

const VersionContext = createContext<VersionWiring | null>(null);
export const useVersion = () => useContext(VersionContext);

export function VersionProvider({
  actions,
  onUpgrade,
  children,
}: {
  actions?: VersionActions;
  /** Asks the agent for the upgrade: sent now, or queued while a turn runs. */
  onUpgrade?: (text: string) => void;
  children: ReactNode;
}) {
  const [answer, setAnswer] = useState<VersionAnswer>();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!actions) return;
    const stop = new AbortController();
    const read = () =>
      void actions.read(stop.signal).then((next) => {
        if (next && !stop.signal.aborted) setAnswer(next);
      });
    read();
    // Coming back to the studio reads again (at most every ten minutes: `versionActions`).
    window.addEventListener('focus', read);
    return () => {
      stop.abort();
      window.removeEventListener('focus', read);
    };
  }, [actions]);
  if (!actions) return <>{children}</>;
  const act = (body: VersionBody) => void actions.act(body).then((next) => next && setAnswer(next));
  return (
    <VersionContext
      value={{
        answer,
        open: () => {
          setOpen(true);
          updateNotice('opened', answer?.news);
        },
        act,
      }}
    >
      {children}
      <VersionSheet
        answer={answer}
        open={open}
        close={() => setOpen(false)}
        act={act}
        seen={() => setAnswer((old) => old && { ...old, now: null })}
        onUpgrade={onUpgrade}
      />
    </VersionContext>
  );
}
