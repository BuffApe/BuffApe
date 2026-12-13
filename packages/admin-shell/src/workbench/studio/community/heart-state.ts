// The heart's state and handlers (C4): the server's reply, the panel's open state, the email typed
// and whether the letter's sign-up went through. HeartButton only lays them out.
import type { HeartBody, HeartReply } from '@buffcore/contracts/workbench';
import { useLocale } from '@buffcore/i18n/react';
import { useCallback, useEffect, useState } from 'react';
import { heartCall, onHeartWin, useHeartLink } from './heart-api.ts';

export function useHeart() {
  const link = useHeartLink();
  const { locale } = useLocale();
  const [heart, setHeart] = useState<HeartReply>();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState<string>();
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);

  const call = useCallback(
    async (body?: HeartBody) => {
      const reply = link && (await heartCall(link, body));
      if (reply) setHeart(reply);
      return reply;
    },
    [link],
  );
  useEffect(() => {
    if (!link) return;
    void call();
    return onHeartWin(() => void call({ action: 'win' }));
  }, [link, call]);

  const shown = email ?? heart?.email ?? '';
  const close = () => {
    setOpen(false);
    setSent(false);
    setFailed(false);
  };
  const toggle = () => {
    if (open) return close();
    setOpen(true);
    if (heart?.dot) void call({ action: 'opened' });
  };
  const onStar = async (go: boolean) => {
    if (go && heart?.repository) window.open(heart.repository, '_blank', 'noopener,noreferrer');
    const reply = await call({ action: 'star' });
    if (reply && !reply.letter && !sent) close();
  };
  const onSubscribe = async () => {
    const reply = await call({ action: 'letter', email: shown.trim(), locale });
    setFailed(!reply);
    setSent(Boolean(reply));
  };
  return { heart, open, sent, failed, shown, setEmail, close, toggle, onStar, onSubscribe };
}
