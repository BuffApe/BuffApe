// Usage sharing's container (C8): settles the page's copy of the install ID on start, reads the
// server's reply, shows the ask when the server says it is due, holds the Usage data page, and
// sends the studio's own events while sharing is on. Without a link (a hosted studio, a reviewer,
// a drawn scene) it draws nothing and sends nothing.
import type { UsageBody, UsageReply } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { PHONE_BELOW, useNarrow } from '../../../use-narrow.ts';
import type { StudioPage } from '../types.ts';
import type { HeartLinkValue } from './heart-api.ts';
import { UsageAskView } from './UsageAskView.tsx';
import { UsagePageView } from './UsagePageView.tsx';
import { exportLog, settleInstall, setUsageSender, studioEvent, usageCall } from './usage-api.ts';

const UsageContext = createContext<(() => void) | null>(null);
/** Opens Usage data; null outside the local studio. */
export const useUsagePage = () => useContext(UsageContext);

export function UsageProvider({
  link,
  page,
  children,
}: {
  link?: HeartLinkValue;
  /** The place shown now: each change is `place_opened`. */
  page: StudioPage;
  children: ReactNode;
}) {
  const t = useT();
  const phone = useNarrow(PHONE_BELOW);
  const [reply, setReply] = useState<UsageReply>();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string>();
  useEffect(() => {
    if (!link) return;
    let live = true;
    void settleInstall(link)
      .then(() => usageCall(link))
      .then((next) => live && typeof next === 'object' && setReply(next));
    return () => {
      live = false;
    };
  }, [link]);
  const sharing = !!link && !!reply?.sharing;
  useEffect(() => {
    setUsageSender(sharing ? link : undefined);
    return () => setUsageSender(undefined);
  }, [sharing, link]);
  useEffect(() => {
    // The page ids are the list's places (`StudioPage`); the server checks each against the list.
    if (sharing) studioEvent('place_opened', { place: page });
  }, [sharing, page]);
  if (!link) return <>{children}</>;

  const act = async (body: UsageBody, done?: string) => {
    const next = await usageCall(link, body);
    if (next === 'failed') setNotice(t('studio.usage.forgetFailed'));
    else if (next) {
      setReply(next);
      setNotice(done);
    }
  };
  return (
    <UsageContext
      value={() => {
        setOpen(true);
        // The log is live: opening the page reads it again.
        void usageCall(link).then((next) => typeof next === 'object' && setReply(next));
      }}
    >
      {children}
      {reply?.ask && !open && (
        <UsageAskView
          sample={reply.sample}
          eventsUrl={reply.eventsUrl}
          onShare={() => void act({ action: 'on' })}
          onLater={() => void act({ action: 'later' })}
        />
      )}
      {reply && open && (
        <UsagePageView
          reply={reply}
          phone={phone}
          notice={notice}
          onClose={() => {
            setOpen(false);
            setNotice(undefined);
          }}
          onTurn={(on) => void act({ action: on ? 'on' : 'off' })}
          onReset={() => void act({ action: 'reset' }, t('studio.usage.resetDone'))}
          onForget={() => void act({ action: 'forget' }, t('studio.usage.forgotten'))}
          onExport={() => void exportLog(link)}
        />
      )}
    </UsageContext>
  );
}
