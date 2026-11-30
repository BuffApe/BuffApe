import { listReportCategories, sendReport } from '@buffcore/contracts/inbox';
import { ApiCallError } from '@buffcore/sdk';
import { useRoute } from '@buffcore/sdk/react';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { useShell } from '../context.ts';
import { ReportProblemSheet } from './ReportProblemSheet.tsx';

/**
 * "Report a problem" from anywhere in the app: `useReportProblem()` opens the sheet over the screen
 * the person is on. The shell keeps one sheet; it sends `POST /v1/reports` as the member, or as
 * the profile on a device.
 */

/** Open the sheet; `ref` names what the report is about, as `<type>:<id>` (e.g. `session:<id>`). */
export type OpenReport = (ref?: string) => void;

const ReportContext = createContext<OpenReport | null>(null);

/** Opens "Report a problem" over the current screen. Inside `<AppShell>` only. */
export function useReportProblem(): OpenReport {
  const open = useContext(ReportContext);
  if (!open) throw new Error('useReportProblem is only available inside <AppShell>.');
  return open;
}

/** Gives `useReportProblem()` to the app and shows the sheet while it is open. */
export function ReportProblemProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState<{ ref?: string } | null>(null);
  const [open] = useState<OpenReport>(() => (ref?: string) => setOpened(ref ? { ref } : {}));
  return (
    <ReportContext.Provider value={open}>
      {children}
      {opened ? <ReportProblem reportRef={opened.ref} onClose={() => setOpened(null)} /> : null}
    </ReportContext.Provider>
  );
}

const tooMany = (e: unknown) => e instanceof ApiCallError && e.code === 'too_many_reports';

/** The sheet, wired: the product's categories, then send; the thanks or what went wrong. */
function ReportProblem({
  reportRef,
  onClose,
}: {
  reportRef?: string | undefined;
  onClose: () => void;
}) {
  const { api } = useShell();
  const categories = useRoute(api, listReportCategories, {});
  const list = categories.data?.categories ?? [];
  const [picked, setPicked] = useState<string>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<'tooMany' | 'failed'>();
  const category = picked ?? list[0] ?? '';

  const send = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api.call(sendReport, {
        body: { category, text, ...(reportRef ? { ref: reportRef } : {}) },
      });
      setSent(true);
    } catch (e) {
      setError(tooMany(e) ? 'tooMany' : 'failed');
    } finally {
      setBusy(false);
    }
  };

  const failed = error ?? (categories.error ? 'failed' : undefined);
  return (
    <ReportProblemSheet
      categories={list}
      category={category}
      onCategory={setPicked}
      text={text}
      onText={setText}
      onSend={() => void send()}
      onClose={onClose}
      busy={busy}
      sent={sent}
      {...(failed ? { error: failed } : {})}
    />
  );
}
