// The studio's preview keeps one workspace while the customer app starts, runs, stops or is
// refused: the running app's parts report what the workspace shows, and only the app's slot
// changes, so the console's frame beside it is never put back in the page (or loaded again).
import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from 'react';
import { PrototypePreview, type PrototypePreviewProps } from './PrototypePreview.tsx';

type Report = (view: PrototypePreviewProps | undefined) => void;
const ReportContext = createContext<Report | null>(null);

/**
 * The workspace, drawn once: `live` while the app may run, when what its parts report is shown;
 * `waiting` otherwise, and until they report.
 */
export function PreviewSlot({
  live,
  waiting,
  children,
}: {
  live: boolean;
  waiting: PrototypePreviewProps;
  children: ReactNode;
}) {
  const [reported, setReported] = useState<PrototypePreviewProps>();
  return (
    <>
      <PrototypePreview {...(live && reported ? reported : waiting)} />
      <ReportContext.Provider value={setReported}>{children}</ReportContext.Provider>
    </>
  );
}

/** Shows `view` in the workspace above, for as long as the caller is in the page. */
export function useShowPreview(view: PrototypePreviewProps) {
  const report = useContext(ReportContext);
  useLayoutEffect(() => {
    report?.(view);
  });
  useLayoutEffect(() => () => report?.(undefined), [report]);
}
