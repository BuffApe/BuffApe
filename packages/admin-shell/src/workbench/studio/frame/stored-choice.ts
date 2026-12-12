// The studio's own view choices the browser remembers (Details, the chime, the panels): kept as the
// console keeps its theme and rail, under `ape.admin.studio.*`, and lasting a visit when storage is off.
import { useCallback, useState } from 'react';
import { stored } from '../../../admin-context.ts';

/** An on/off choice, `fallback` until the person picks. */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    const saved = stored.get(`studio.${key}`);
    return saved === null ? fallback : saved === 'on';
  });
  const set = useCallback(
    (next: boolean) => {
      setOn(next);
      stored.set(`studio.${key}`, next ? 'on' : 'off');
    },
    [key],
  );
  return [on, set];
}

/** A whole number the person set (a panel's width), or undefined until they set one. */
export function useStoredNumber(
  key: string,
): [number | undefined, (value: number | undefined) => void] {
  const [value, setValue] = useState(() => {
    const saved = Number.parseInt(stored.get(`studio.${key}`) ?? '', 10);
    return Number.isFinite(saved) ? saved : undefined;
  });
  const set = useCallback(
    (next: number | undefined) => {
      setValue(next);
      stored.set(`studio.${key}`, next === undefined ? '' : String(Math.round(next)));
    },
    [key],
  );
  return [value, set];
}

/** A choice from a short list (`auto` and the person's picks), the fallback until they pick. */
export function useStoredWord<T extends string>(
  key: string,
  words: readonly T[],
  fallback: T,
): [T, (word: T) => void] {
  const [word, setWord] = useState<T>(() => {
    const saved = stored.get(`studio.${key}`);
    return words.find((known) => known === saved) ?? fallback;
  });
  const set = useCallback(
    (next: T) => {
      setWord(next);
      stored.set(`studio.${key}`, next);
    },
    [key],
  );
  return [word, set];
}
