// The marks a person puts on the running prototype (a numbered comment on a part, an area, a
// drawing), kept per change and version until they are sent, in this studio session's memory.
// The Prototype page and the chat panel read the same sheet: the page draws the marks over the
// app, the panel lists them above the box with one Send.
import type { Attachment, MarkScroll, MarkShotBody } from '@buffcore/contracts/workbench';
import { useEffect, useSyncExternalStore } from 'react';

export type MarkTool = 'select' | 'comment' | 'draw' | 'area';
export type MarkKind = Exclude<MarkTool, 'select'>;
export type MarkDevice = 'mobile' | 'tablet' | 'desktop';
export type MarkBox = { x: number; y: number; w: number; h: number };
/** Where a mark was made: the screen's name for people, and the choice that shows it again. */
export type MarkApp = 'app' | 'console';
export interface MarkPlace {
  /** The customer app or the console; none is the customer app. */
  app?: MarkApp;
  screen: string;
  device: MarkDevice;
  /** A tablet turned on its side; none is upright. */
  orientation?: 'landscape';
  journey?: string;
  step?: number;
  data?: string;
}
export interface Mark {
  id: number;
  kind: MarkKind;
  note: string;
  /** A comment's part, as the app named it; none for "this spot". */
  part?: string;
  place: MarkPlace;
  /** The app's page size when marked, in its own px: the picture is shot at this size. */
  view: { width: number; height: number };
  /** A comment's point (w = h = 0) or an area's box, in the app's px. */
  box?: MarkBox;
  /** A drawing's points, in the app's px. */
  points?: readonly (readonly [number, number])[];
  /** How far the app was scrolled (as it said): the px above are on the screen at that scroll. */
  scroll?: MarkScroll;
}
export interface MarkSheet {
  marks: readonly Mark[];
  more: string;
}
/** The open Prototype page: its sheet, and how it shoots a marked screen. */
export interface MarksPage {
  key: string;
  change: string;
  version: string;
  locale: string;
  mode: 'light' | 'dark';
  shoot?: (body: MarkShotBody) => Promise<Attachment | undefined>;
}
/** The most marks one message carries, and the most points one drawing keeps. */
export const MARKS = 20;
export const DRAWN_POINTS = 400;

const empty: MarkSheet = { marks: [], more: '' };
const sheets = new Map<string, MarkSheet>();
const listeners = new Set<() => void>();
let active: MarksPage | undefined;
let shown: { key: string; id: number; at: number } | undefined;
let nextId = 1;
/** A mark's answer from the app (its part and scroll) that has not come yet; at most 1.5 s. */
const asking = new Map<number, Promise<unknown>>();
const emit = () => {
  for (const listener of listeners) listener();
};
const put = (key: string, sheet: MarkSheet) => {
  sheets.set(key, sheet);
  emit();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * The same place: a mark is drawn only on the screen and device it was made on (the journey step
 * or data state that shows it; the screen's name is for people and may arrive later).
 */
export function samePlace(a: MarkPlace, b: MarkPlace) {
  return (
    (a.app ?? 'app') === (b.app ?? 'app') &&
    a.device === b.device &&
    a.orientation === b.orientation &&
    a.journey === b.journey &&
    a.step === b.step &&
    a.data === b.data
  );
}

export const marks = {
  sheet: (key: string) => sheets.get(key) ?? empty,
  add(key: string, mark: Omit<Mark, 'id'>): number | undefined {
    const sheet = marks.sheet(key);
    if (sheet.marks.length >= MARKS) return;
    const id = nextId++;
    put(key, { ...sheet, marks: [...sheet.marks, { ...mark, id }] });
    return id;
  },
  update(key: string, id: number, patch: Partial<Pick<Mark, 'note' | 'part' | 'scroll'>>) {
    const sheet = marks.sheet(key);
    put(key, { ...sheet, marks: sheet.marks.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  },
  remove(key: string, id: number) {
    const sheet = marks.sheet(key);
    put(key, { ...sheet, marks: sheet.marks.filter((m) => m.id !== id) });
  },
  more(key: string, more: string) {
    put(key, { ...marks.sheet(key), more });
  },
  /**
   * The marks that went (by id) leave the sheet; marks made or notes changed since stay, and so do
   * the words for anything else unless they are the ones that went.
   */
  sent(key: string, went: MarkSheet) {
    const sheet = marks.sheet(key);
    const gone = new Map(went.marks.map((mark) => [mark.id, mark.note]));
    const left = sheet.marks.filter((mark) => gone.get(mark.id) !== mark.note);
    const more = sheet.more === went.more ? '' : sheet.more;
    if (!left.length && !more) return marks.clear(key);
    put(key, { marks: left, more });
  },
  /** The app's answer for mark `id` is on its way: a Send waits for it. */
  asked(id: number, answer: Promise<unknown>) {
    const settled = answer.then(
      () => undefined,
      () => undefined,
    );
    asking.set(id, settled);
    void settled.then(() => {
      if (asking.get(id) === settled) asking.delete(id);
    });
  },
  /** Once every answer for these marks has come (or given up). */
  answered: (list: readonly Mark[]) =>
    Promise.all(list.map((mark) => asking.get(mark.id))).then(() => undefined),
  /** Sent, or Clear all: the sheet starts again. */
  clear(key: string) {
    sheets.delete(key);
    emit();
  },
  /** The Prototype page that is open names its sheet; the panel lists that one. */
  activate(page: MarksPage | undefined) {
    active = page;
    emit();
  },
  active: () => active,
  /** A click on a mark in the list asks the page to show its screen and device. */
  show(key: string, id: number) {
    shown = { key, id, at: (shown?.at ?? 0) + 1 };
    emit();
  },
  shown: () => shown,
  /** Tests only: forget every sheet. */
  reset() {
    sheets.clear();
    asking.clear();
    active = undefined;
    shown = undefined;
    emit();
  },
};

/** The sheet for `key`, kept up to date. */
export function useMarkSheet(key: string | undefined): MarkSheet {
  return useSyncExternalStore(
    subscribe,
    () => (key ? marks.sheet(key) : empty),
    () => empty,
  );
}

/** The open Prototype page, for the panel. */
export function useActiveMarks(): MarksPage | undefined {
  return useSyncExternalStore(subscribe, marks.active, () => undefined);
}

/** The latest "show this mark" request. */
export function useShownMark() {
  return useSyncExternalStore(subscribe, marks.shown, () => undefined);
}

/** While the page is open, its sheet is the one the panel lists. */
export function useMarksPage(page: MarksPage | undefined) {
  const { key, change, version, locale, mode, shoot } = page ?? {};
  useEffect(() => {
    const next =
      key && change && version && locale && mode
        ? { key, change, version, locale, mode, shoot }
        : undefined;
    marks.activate(next);
    return () => {
      if (marks.active() === next) marks.activate(undefined);
    };
  }, [key, change, version, locale, mode, shoot]);
}
