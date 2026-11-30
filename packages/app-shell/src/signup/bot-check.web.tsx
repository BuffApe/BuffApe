import type { SignInOptions } from '@buffcore/contracts/identity';
import { useEffect, useRef } from 'react';
import { ANSWER_MS, type BotCheck, TURNSTILE_SCRIPT } from './bot-check.ts';

/**
 * Turnstile on the web: its script loads once sign-up shows, its widget sits at the bottom of the
 * page, seen only when it needs the person to tap, and each answer is asked for at submit.
 */

interface Turnstile {
  render(box: HTMLElement, options: Record<string, unknown>): string;
  execute(id: string): void;
  reset(id: string): void;
  remove(id: string): void;
}

let script: Promise<Turnstile> | undefined;

function load(): Promise<Turnstile> {
  script ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = TURNSTILE_SCRIPT;
    tag.async = true;
    tag.onload = () => {
      const api = (window as { turnstile?: Turnstile }).turnstile;
      if (api) resolve(api);
      else reject(new Error('Turnstile did not start'));
    };
    tag.onerror = () => {
      script = undefined;
      reject(new Error('Turnstile did not load'));
    };
    document.head.append(tag);
  });
  return script;
}

export function useBotCheck(check: SignInOptions['botCheck'], _baseUrl: string): BotCheck {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: Turnstile; id: string } | undefined>(undefined);
  const waiting = useRef<((answer?: string) => void) | undefined>(undefined);
  const siteKey = check?.siteKey;

  useEffect(() => {
    if (!siteKey) return;
    let gone = false;
    const settle = (answer?: string) => {
      waiting.current?.(answer);
      waiting.current = undefined;
    };
    load()
      .then((api) => {
        if (gone || !box.current) return;
        const id = api.render(box.current, {
          sitekey: siteKey,
          appearance: 'interaction-only',
          execution: 'execute',
          callback: (answer: string) => settle(answer),
          'error-callback': () => settle(),
          'expired-callback': () => settle(),
        });
        widget.current = { api, id };
        // Sign-up asked before the script was ready.
        if (waiting.current) api.execute(id);
      })
      .catch(() => settle());
    return () => {
      gone = true;
      if (widget.current) widget.current.api.remove(widget.current.id);
      widget.current = undefined;
    };
  }, [siteKey]);

  const answer = () =>
    new Promise<string | undefined>((resolve) => {
      if (!siteKey) return resolve(undefined);
      const timer = setTimeout(() => done(), ANSWER_MS);
      const done = (value?: string) => {
        clearTimeout(timer);
        resolve(value);
      };
      waiting.current = done;
      const ready = widget.current;
      if (!ready) return;
      ready.api.reset(ready.id);
      ready.api.execute(ready.id);
    });

  const element = siteKey ? (
    <div
      ref={box}
      style={{
        position: 'fixed',
        insetInline: 0,
        insetBlockEnd: 0,
        display: 'flex',
        justifyContent: 'center',
      }}
    />
  ) : null;
  return { element, answer };
}
