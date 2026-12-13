// The problem flag in the top bar (C9) and the report it opens. The picture is taken first, with the
// browser's one "share this tab" prompt, then the sheet opens on a cleaned draft from the studio's
// own server. The sheet keeps one draft file: each new draft replaces the last, a removed line is
// never saved, and closing without Send deletes it. On Send the server sends; the page never talks
// to the project's home. Without a link (a hosted studio, a reviewer, a drawn scene) or with
// reports turned off, it draws nothing.
import type {
  ReportDetail,
  ReportKind,
  ReportResult,
  ReportStudioDraftBody,
} from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import { IconButton } from '../../../components/IconButton.tsx';
import { useHeartLink } from './heart-api.ts';
import { ReportAfter, ReportSheet } from './ReportSheet.tsx';
import {
  onReportOpen,
  type ReportFrom,
  reportState,
  sendReport,
  studioErrors,
} from './report-api.ts';
import { burnBoxes, captureTab, type HideBox, pictureFile } from './report-picture.ts';
import { type SheetDrafts, sheetDrafts } from './sheet-drafts.ts';

type Open = { from?: ReportFrom; id?: string; details: ReportDetail[]; install?: boolean };

const client = (): ReportStudioDraftBody['client'] => ({
  browser: navigator.userAgent,
  screen: `${window.screen.width}x${window.screen.height}`,
  language: navigator.language,
  page: window.location.pathname,
  errors: studioErrors(),
});

export function ReportFlag() {
  const t = useT();
  const link = useHeartLink();
  const [discussions, setDiscussions] = useState<string | null | undefined>();
  const [open, setOpen] = useState<Open>();
  const [result, setResult] = useState<ReportResult>();
  const [kind, setKind] = useState<ReportKind>('broke');
  const [what, setWhat] = useState('');
  const [expected, setExpected] = useState('');
  // Nothing stores the letter's address: the field starts empty.
  const [email, setEmail] = useState('');
  const [picture, setPicture] = useState<{ src: string; boxes: HideBox[] } | null>(null);
  const [pasteRefused, setPasteRefused] = useState(false);
  const [lastTurn, setLastTurn] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);

  const drafts = useRef<SheetDrafts | undefined>(undefined);
  const removedNow = useRef<string[]>([]);
  const turnNow = useRef(false);
  /** Set while a send is on its way: the whole sheet is locked, in the same tick as the click. */
  const sending = useRef(false);
  const body = (
    sheet: Open | undefined,
    turn: boolean,
    gone: readonly string[],
    replaces?: string,
    extra = {},
  ): ReportStudioDraftBody => ({
    kind,
    what: what.trim() || ' ',
    lastTurn: turn,
    removed: [...gone],
    ...(sheet?.from && { from: sheet.from }),
    ...(replaces && { replaces }),
    client: client(),
    ...extra,
  });

  const start = async (from?: ReportFrom) => {
    if (!link) return;
    drafts.current?.close();
    const sheet = sheetDrafts(link);
    drafts.current = sheet;
    setPicture(null);
    removedNow.current = [];
    turnNow.current = false;
    setLastTurn(false);
    setNotice(undefined);
    const src = await captureTab();
    if (src) setPicture({ src, boxes: [] });
    const draft = await sheet.draft((replaces) => body({ from, details: [] }, false, [], replaces));
    if (draft) setOpen({ from, id: draft.id, details: draft.details, install: !!draft.install });
    else if (drafts.current === sheet) {
      setOpen({ from, details: [] });
      setNotice(t('studio.report.failed'));
    }
  };
  // Registered once per link; each call reads the latest `start`.
  const starter = useRef(start);
  starter.current = start;

  useEffect(() => {
    if (!link) return;
    let live = true;
    let stop: (() => void) | undefined;
    void reportState(link).then((state) => {
      if (!live || !state?.on) return;
      setDiscussions(state.discussions);
      stop = onReportOpen((from) => void starter.current(from));
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [link]);

  if (!link || discussions === undefined) return null;
  const reset = () => {
    setOpen(undefined);
    setResult(undefined);
    setWhat('');
    setExpected('');
    setEmail('');
    setKind('broke');
  };
  /** A sheet handler that does nothing while a send is on its way. */
  const unlocked =
    <A extends unknown[]>(handle: (...args: A) => void) =>
    (...args: A) => {
      if (!sending.current) handle(...args);
    };
  /** Closed without Send: every draft of the sheet is deleted, even one still on its way. */
  const cancel = () => {
    drafts.current?.close();
    reset();
  };
  const redraft = async (turn: boolean, gone: readonly string[]) => {
    const sheet = drafts.current;
    if (!open || !sheet) return;
    const draft = await sheet.draft((replaces) => body(open, turn, gone, replaces));
    // Each reply says again whether the install ID goes: sharing may have changed meanwhile.
    if (draft)
      setOpen(
        (now) => now && { ...now, id: draft.id, details: draft.details, install: !!draft.install },
      );
  };
  const send = async () => {
    const sheet = drafts.current;
    if (!open || !sheet || sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      let shot: string | undefined;
      if (picture) {
        shot = await burnBoxes(picture.src, picture.boxes).catch(() => undefined);
        if (!shot) {
          setNotice(t('studio.report.picture.tooBig'));
          return;
        }
      }
      const extra = {
        expected,
        ...(email.trim() && { email: email.trim() }),
        ...(shot && { picture: shot }),
      };
      const draft = await sheet.draft((replaces) =>
        body(open, turnNow.current, removedNow.current, replaces, extra),
      );
      if (!draft) throw new Error('draft');
      // Only what the person saw goes: a line that changed since is shown again first.
      if (JSON.stringify(draft.details) !== JSON.stringify(open.details)) {
        setOpen({ ...open, id: draft.id, details: draft.details, install: !!draft.install });
        setNotice(t('studio.report.changed'));
        return;
      }
      setOpen({ ...open, id: draft.id });
      const sent = await sendReport(link, draft.id, [...removedNow.current]);
      sheet.sent(draft.id);
      setResult(sent);
    } catch (error) {
      // The server cleaned the saved draft again and it differs from what was shown: nothing went.
      setNotice(
        t(
          (error as Error).message === 'changed'
            ? 'studio.report.lookAgain'
            : 'studio.report.failed',
        ),
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <IconButton
        icon="flag"
        label={t('studio.report.flag')}
        quiet
        style={{
          width: 'calc(var(--control-sm) + var(--space-1))',
          height: 'calc(var(--control-sm) + var(--space-1))',
        }}
        onClick={() => void start()}
      />
      {result ? (
        <ReportAfter result={result} onClose={reset} />
      ) : (
        open && (
          <ReportSheet
            kind={kind}
            what={what}
            expected={expected}
            email={email}
            picture={picture}
            pasteRefused={pasteRefused}
            details={open.details}
            lastTurn={lastTurn}
            agent={open.details.find((d) => d.key === 'agent')?.value.split(' · ')[0] ?? ''}
            discussions={discussions}
            notice={notice}
            busy={busy}
            install={!!open.install}
            onKind={unlocked(setKind)}
            onWhat={unlocked(setWhat)}
            onExpected={unlocked(setExpected)}
            onEmail={unlocked(setEmail)}
            onBox={unlocked((box: HideBox) => {
              if (picture) setPicture({ ...picture, boxes: [...picture.boxes, box] });
            })}
            onRemovePicture={unlocked(() => setPicture(null))}
            onFile={unlocked(
              (file: File) =>
                void pictureFile(file).then((src) => {
                  setPasteRefused(!src);
                  if (src) setPicture({ src, boxes: [] });
                }),
            )}
            onRemove={unlocked((key: string) => {
              // From the ref: a second quick removal must not read a stale list.
              const next = [...removedNow.current, key];
              removedNow.current = next;
              // The saved draft is redrafted without the line at once: it is never on disk.
              setOpen(
                (now) =>
                  now && {
                    ...now,
                    details: now.details.map((d) =>
                      next.includes(d.key) ? { ...d, value: '', removed: true } : d,
                    ),
                  },
              );
              void redraft(turnNow.current, next);
            })}
            onLastTurn={unlocked((on: boolean) => {
              turnNow.current = on;
              setLastTurn(on);
              void redraft(on, removedNow.current);
            })}
            onSend={() => void send()}
            onClose={unlocked(cancel)}
          />
        )
      )}
    </>
  );
}
