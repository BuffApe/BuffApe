// The AI › Profiles routes' answers as the views show them: operator IDs become names (never an
// ID on screen), and a draft being edited shows what it will save. Plain functions, and what the
// purpose's pages share (`useWho`, `PurposePage`).
import type {
  ProfileDraft as DraftAnswer,
  ProfileSpec,
  ReplayComparison as ReplayAnswer,
  PurposeRow as RowAnswer,
  ProfileVersion as VersionAnswer,
} from '@buffcore/contracts/ai';
import { useT } from '@buffcore/i18n/react';
import type { useConfirm } from '../../components/ConfirmDialog.tsx';
import type { Names } from '../inbox/labels.ts';
import { useNames } from '../inbox/useNames.ts';
import type {
  DraftChange,
  ProfileDraft,
  ProfileVersion,
  PurposeRow,
  ReplayComparison,
} from './profile-types.ts';

/** How often a running comparison is read again. */
export const REPLAY_POLL_MS = 3000;

/** A pause in editing this long saves the draft. */
export const SAVE_MS = 600;

/** An operator's name; `someone` when the list can't say (never the raw ID). */
export type Who = (id: string) => string;

export const whoOf =
  (names: Names, someone: string): Who =>
  (id) =>
    names[id] ?? someone;

/** Operator IDs as names, for every page here. */
export function useWho(): Who {
  const t = useT();
  return whoOf(useNames(), t('admin.ai.profiles.someone'));
}

/** A purpose's pages: its history, its draft, the draft's comparison. */
export type Step = 'history' | 'draft' | 'replay';

/** What each of a purpose's pages gets: the purpose, its one confirm, and the way to another page (`null`: the list). */
export interface PurposePage {
  purpose: string;
  confirm: ReturnType<typeof useConfirm>;
  go: (step: Step | null) => void;
}

export const version = (v: VersionAnswer, who: Who): ProfileVersion => ({
  ...v,
  by: v.by === null ? null : who(v.by),
});

export const purposeRow = (row: RowAnswer, who: Who): PurposeRow => ({
  ...row,
  published: row.published && version(row.published, who),
});

/** What a draft saves: its runtime, candidates, choice, instructions and limits. */
export const specOf = (v: ProfileSpec): ProfileSpec => ({
  runtime: v.runtime,
  candidates: v.candidates,
  choose: v.choose,
  instructions: v.instructions,
  limits: v.limits,
});

/** JSON with its keys sorted, so equal values compare equal whatever their key order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );

const FIELDS = ['runtime', 'candidates', 'choose', 'instructions', 'limits'] as const;

/** What `next` changed since the published version, as the server counts it. */
export const changesOf = (published: ProfileSpec, next: ProfileSpec): DraftChange[] =>
  FIELDS.filter((f) => canonical(published[f]) !== canonical(next[f]));

/**
 * The draft as the page shows it. With edits not saved yet, it shows them: what they change, and
 * no comparison (saving a change clears it on the server too).
 */
export function draftShown(answer: DraftAnswer, edit: ProfileSpec | null, who: Who): ProfileDraft {
  const draft = version(answer.draft, who);
  const published = version(answer.published, who);
  if (!edit)
    return { ...answer, draft, published, replay: answer.replay && replayBy(answer.replay, who) };
  return {
    ...answer,
    draft: { ...draft, ...edit },
    published,
    changes: changesOf(specOf(answer.published), edit),
    replay: null,
  };
}

const replayBy = <R extends { by: string }>(r: R, who: Who): R => ({ ...r, by: who(r.by) });

export const comparison = (c: ReplayAnswer, who: Who): ReplayComparison => replayBy(c, who);
