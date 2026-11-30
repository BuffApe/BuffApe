import type { Chat } from '@buffcore/contracts/workbench';
import { useLocale, useT } from '@buffcore/i18n/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type QuestionChoice, transcriptChoices } from './question-transcript.ts';
import { isChoiceQuestion, questionKey } from './questions.ts';

export type { QuestionChoice } from './question-transcript.ts';

export const CHOICE_ACK_WAIT_MS = 10_000;

type PendingRequest = {
  text: string;
  chatId: string;
  previousRequestAt?: string;
  previousEndAt?: string;
  accepted: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

/** Hold one send until its stored request is visible; question state still belongs to the transcript. */
export function useQuestionChoices(
  chat: Chat,
  send: (text: string) => Promise<boolean>,
  clearEcho?: (text: string) => void,
) {
  const t = useT();
  const { locale } = useLocale();
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<{ chatId: string; choice: QuestionChoice }>();
  const latest = useRef({ chat, send, clearEcho, t, locale, sending, active: true });
  latest.current = { ...latest.current, chat, send, clearEcho, t, locale, sending };
  const pending = useRef<PendingRequest | undefined>(undefined);
  const release = useCallback(() => {
    if (pending.current?.timer !== undefined) clearTimeout(pending.current.timer);
    if (pending.current && latest.current.active) latest.current.clearEcho?.(pending.current.text);
    pending.current = undefined;
    latest.current.sending = false;
    if (latest.current.active) setSending(false);
  }, []);
  const reconcile = useCallback(() => {
    const waiting = pending.current;
    if (!waiting) return;
    const shown = latest.current.chat;
    if (!waiting.chatId && shown.page === 'brief' && shown.id) waiting.chatId = shown.id;
    if (!waiting.accepted) return;
    const request = shown.messages.findLast(
      (message) => message.from === 'you' && message.text === waiting.text,
    );
    const end = shown.messages.findLast((message) => message.end);
    if (
      shown.page !== 'brief' ||
      (waiting.chatId && waiting.chatId !== shown.id) ||
      (request && request.at !== waiting.previousRequestAt) ||
      (end && end.at !== waiting.previousEndAt)
    )
      release();
  }, [release]);
  useEffect(() => {
    latest.current.active = true;
    return () => {
      latest.current.active = false;
      release();
    };
  }, [release]);
  useEffect(() => {
    reconcile();
  });
  const choose = useCallback(
    async (question: string, number = 1) => {
      if (!latest.current.active || latest.current.sending) return;
      const { chat, send, t, locale } = latest.current;
      const previous = transcriptChoices(chat)[questionKey(question, number)];
      if (
        chat.page !== 'brief' ||
        chat.state === 'running' ||
        !isChoiceQuestion(question) ||
        !Number.isSafeInteger(number) ||
        number < 1 ||
        previous?.status === 'pending' ||
        previous?.status === 'delegated'
      )
        return;
      const numbered = t('studio.questions.numbered', {
        number: new Intl.NumberFormat(locale, { useGrouping: false }).format(number),
        question,
      });
      const text = t('studio.questions.request', { question: numbered });
      const attempt: PendingRequest = {
        text,
        chatId: chat.id,
        accepted: false,
        previousRequestAt: chat.messages.findLast(
          (message) => message.from === 'you' && message.text === text,
        )?.at,
        previousEndAt: chat.messages.findLast((message) => message.end)?.at,
      };
      pending.current = attempt;
      setFailed(undefined);
      latest.current.sending = true;
      setSending(true);
      try {
        const accepted = await send(text);
        if (pending.current !== attempt) return;
        if (!accepted) {
          setFailed({
            chatId: latest.current.chat.id,
            choice: { question, number, status: 'failed' },
          });
          release();
          return;
        }
        attempt.accepted = true;
        attempt.timer = setTimeout(() => {
          reconcile();
          if (pending.current !== attempt) return;
          setFailed({
            chatId: latest.current.chat.id,
            choice: { question, number, status: 'failed' },
          });
          release();
        }, CHOICE_ACK_WAIT_MS);
        reconcile();
      } catch {
        // Failed sends remain retryable; successful sends wait for their stored request.
        if (pending.current === attempt) release();
      }
    },
    [reconcile, release],
  );
  const choices = transcriptChoices(chat, sending);
  if (failed && chat.page === 'brief' && failed.chatId === chat.id) {
    const key = questionKey(failed.choice.question, failed.choice.number);
    choices[key] ??= failed.choice;
  }
  return { choices, choose, sending };
}
