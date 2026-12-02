// The comp page's reads: the comp (screens, references, approval) and each picture by name, as
// object addresses the page draws. Re-read while the page is open, so a redrawn comp shows.
import {
  type PrototypeCompReply,
  prototypeCompReplySchema,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { useEffect, useRef, useState } from 'react';

export interface CompReads {
  read: (signal?: AbortSignal) => Promise<PrototypeCompReply | undefined>;
  picture: (name: string, signal?: AbortSignal) => Promise<Blob | undefined>;
  approve: (fingerprint: string) => Promise<unknown>;
}

export function compReads(
  fetch: typeof globalThis.fetch,
  headers: Record<string, string>,
  post: (path: string, body: unknown) => Promise<unknown>,
): CompReads {
  return {
    read: async (signal) => {
      try {
        const res = await fetch(workbenchApi.prototypeComp, { headers, signal });
        return res.ok ? prototypeCompReplySchema.parse(await res.json()) : undefined;
      } catch {
        return undefined;
      }
    },
    picture: async (name, signal) => {
      const res = await fetch(`${workbenchApi.prototypeComp}/picture/${encodeURIComponent(name)}`, {
        headers,
        signal,
      });
      return res.ok ? res.blob() : undefined;
    },
    approve: (fingerprint) => post('/api/approve', { kind: 'comp', fingerprint }),
  };
}

/** The pictures' names a reply asks for, with what makes each one new (the comp's fingerprint). */
const wanted = (reply: PrototypeCompReply) => [
  ...reply.screens.flatMap((screen) => [screen.light, screen.dark].filter((n) => n !== undefined)),
  ...reply.references.filter((name) => name !== null),
];

export function usePrototypeComp(reads: CompReads | undefined, every = 5000) {
  const [reply, setReply] = useState<PrototypeCompReply>();
  const load = useRef<() => void>(undefined);
  useEffect(() => {
    if (!reads) return;
    const request = new AbortController();
    load.current = () =>
      void reads.read(request.signal).then((next) => {
        if (next && !request.signal.aborted) setReply(next);
      });
    load.current();
    const timer = setInterval(load.current, every);
    return () => {
      request.abort();
      clearInterval(timer);
    };
  }, [reads, every]);
  // The pictures are read again only when the comp or its references change.
  const key = reply ? JSON.stringify([reply.fingerprint, wanted(reply)]) : '';
  const [pictures, setPictures] = useState<{ key: string; urls: Record<string, string> }>();
  useEffect(() => {
    if (!reads || !key) return;
    const [, names] = JSON.parse(key) as [string, string[]];
    const request = new AbortController();
    const urls: Record<string, string> = {};
    void Promise.all(
      names.map(async (name) => {
        const blob = await reads.picture(name, request.signal).catch(() => undefined);
        if (blob && !request.signal.aborted) urls[name] = URL.createObjectURL(blob);
      }),
    ).then(() => {
      if (!request.signal.aborted) setPictures({ key, urls });
    });
    return () => {
      request.abort();
      for (const url of Object.values(urls)) URL.revokeObjectURL(url);
    };
  }, [reads, key]);
  return {
    reply,
    pictures: pictures?.key === key ? pictures.urls : {},
    reload: () => load.current?.(),
  };
}
