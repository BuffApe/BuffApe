import { useEffect, useRef, useState } from 'react';

/** Whole seconds from now until `until` (epoch milliseconds), never below 0. */
const secondsTo = (until: number | undefined): number =>
  until === undefined ? 0 : Math.max(0, Math.ceil((until - Date.now()) / 1000));

/**
 * The seconds left until `until`, ticking once a second; `onEnd` runs once when it reaches 0.
 * With no `until`, nothing ticks and it reads 0.
 */
export function useCountdown(until: number | undefined, onEnd?: () => void): number {
  const [left, setLeft] = useState(() => secondsTo(until));
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    setLeft(secondsTo(until));
    if (until === undefined || secondsTo(until) === 0) return;
    const timer = setInterval(() => {
      const next = secondsTo(until);
      setLeft(next);
      if (next === 0) {
        clearInterval(timer);
        end.current?.();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return left;
}

interface DurationFormatter {
  format(duration: { hours: number; minutes: number; seconds: number }): string;
}
type DurationFormatClass = new (
  locale: string,
  options: {
    style: 'narrow';
    hours?: 'numeric';
    minutes: 'numeric' | '2-digit';
    seconds: '2-digit';
  },
) => DurationFormatter;

/**
 * A wait in the reader's locale, as people read it: `0:30`, `9:59`, or `1:04:59` past an hour,
 * through Intl's DurationFormat. Where the platform lacks it, a clock through DateTimeFormat:
 * `00:30`, `01:04:59`.
 */
export function formatWait(seconds: number, locale: string): string {
  const DurationFormat = (Intl as { DurationFormat?: DurationFormatClass }).DurationFormat;
  const hours = Math.floor(seconds / 3600);
  if (!DurationFormat) return clockWait(seconds, locale, hours > 0);
  const minutes = Math.floor((seconds % 3600) / 60);
  return new DurationFormat(
    locale,
    hours
      ? { style: 'narrow', hours: 'numeric', minutes: '2-digit', seconds: '2-digit' }
      : { style: 'narrow', minutes: 'numeric', seconds: '2-digit' },
  ).format({ hours, minutes, seconds: seconds % 60 });
}

function clockWait(seconds: number, locale: string, hours: boolean): string {
  return new Intl.DateTimeFormat(locale, {
    ...(hours ? { hour: 'numeric', hourCycle: 'h23' } : {}),
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(seconds * 1000));
}
