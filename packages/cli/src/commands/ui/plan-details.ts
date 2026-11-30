import type { PlanFacts } from '@buffcore/contracts/workbench';
import type { Change } from '../change-file.ts';
import {
  briefSection,
  journeyStepItems,
  plain,
  planSections,
  stepItems,
  withoutComments,
} from './plan-files.ts';
import { appendLines, appendText, clipText, type SavedRead, savedBudget } from './plan-limits.ts';

type Detail = NonNullable<PlanFacts['journeys'][number]['details']>[number];

export function changeDetail(change: Change) {
  const prefix = clipText(change.body, savedBudget);
  const body = { ...prefix, value: withoutComments(prefix.value) };
  let truncated = body.truncated;
  const collected = new Map<string, string[]>();
  for (const { heading, body: text } of planSections(body.value)) {
    const key =
      heading.toLowerCase() === 'scope (what it uses, what it builds)'
        ? 'scope'
        : heading.toLowerCase();
    const sections = collected.get(key) ?? [];
    sections.push(text);
    collected.set(key, sections);
  }
  const sections: Partial<
    Pick<PlanFacts['changes'][number], 'goal' | 'scope' | 'screens' | 'data' | 'checks' | 'steps'>
  > = {};
  for (const [key, parts] of collected) {
    if (key === 'goal') {
      for (const text of parts) {
        if ((sections.goal?.length ?? 0) >= 4000) {
          truncated ||= Boolean(text.trim());
          continue;
        }
        const read = boundedText(text);
        const joined = appendText(sections.goal, read.value);
        if (joined.value) sections.goal = joined.value;
        truncated ||= read.truncated || joined.truncated;
      }
    } else if (
      key === 'scope' ||
      key === 'screens' ||
      key === 'data' ||
      key === 'checks' ||
      key === 'steps'
    ) {
      for (const text of parts) {
        if ((sections[key]?.length ?? 0) >= 100) {
          truncated ||= Boolean(text.trim());
          continue;
        }
        const read = key === 'steps' ? boundedSteps(text) : boundedLines(text);
        const joined = appendLines(sections[key], read.value);
        if (joined.value.length) sections[key] = joined.value;
        truncated ||= read.truncated || joined.truncated;
      }
    }
  }
  return {
    file: change.file,
    ...sections,
    ...(truncated ? { truncated: true } : {}),
    ...(change.doneWhen.length ? { done: change.doneWhen } : {}),
  };
}

/** Separate columns stay separate; repeated columns of one kind stay in file order. */
export function journeyDetail(
  columns: string[],
  row: string[],
  name: string,
  clipped = false,
  previous?: Detail,
) {
  const detail: Detail = { name };
  let truncated = clipped;
  for (const [key, pattern] of [
    ['base', /^base(?: state)?$/i],
    ['end', /^(?:end(?: state)?|final outcome)$/i],
    ['alternate', /^alternate(?: paths?)?$/i],
    ['failure', /^(?:failure|failing)(?: paths?)?$/i],
    ['branches', /^branches and failures$/i],
  ] as const) {
    for (const [at, column] of columns.entries()) {
      if (!pattern.test(column)) continue;
      const text = row[at] ?? '';
      const full =
        key === 'base' || key === 'end'
          ? (previous?.[key]?.length ?? 0) + (detail[key]?.length ?? 0) >= 4000
          : (previous?.[key]?.length ?? 0) + (detail[key]?.length ?? 0) >= 100;
      if (full) {
        truncated ||= Boolean(text.trim());
        continue;
      }
      if (key === 'base' || key === 'end') {
        const read = boundedText(text);
        const joined = appendText(detail[key], read.value);
        if (joined.value) detail[key] = joined.value;
        truncated ||= read.truncated || joined.truncated;
      } else {
        const read = boundedLines(text);
        const joined = appendLines(detail[key], read.value);
        if (joined.value.length) detail[key] = joined.value;
        truncated ||= read.truncated || joined.truncated;
      }
    }
  }
  if (truncated) detail.truncated = true;
  return Object.keys(detail).length > 1 ? detail : undefined;
}

/** Repeated rows extend the same saved journey; an unread suffix never erases known content. */
export function mergeJourneyDetail(first: Detail, next: Detail): void {
  for (const key of ['base', 'end'] as const) {
    if (!next[key]) continue;
    const read = appendText(first[key], next[key]);
    if (read.value) first[key] = read.value;
    if (read.truncated) first.truncated = true;
  }
  for (const key of ['alternate', 'failure', 'branches'] as const) {
    if (!next[key]?.length) continue;
    const read = appendLines(first[key], next[key]);
    if (read.value.length) first[key] = read.value;
    if (read.truncated) first.truncated = true;
  }
  if (next.truncated) first.truncated = true;
}

/** Apply caps around the base's helpers; no second tag, link or whitespace grammar. */
export function boundedText(text: string, read = briefSection): SavedRead<string> {
  const input = clipText(text);
  const output = clipText(read(input.value));
  return { value: output.value, truncated: input.truncated || output.truncated };
}

const values = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/^- /, ''))
    .filter(Boolean);

function boundedLines(text: string): SavedRead<string[]> {
  const input = clipText(text, savedBudget);
  const parts = values(briefSection(input.value));
  const value: string[] = [];
  let truncated = input.truncated;
  for (const part of parts) {
    if (value.length === 100) {
      truncated = true;
      break;
    }
    const read = clipText(part);
    value.push(read.value);
    truncated ||= read.truncated;
  }
  return { value, truncated };
}

function boundedSteps(text: string): SavedRead<string[]> {
  let truncated = false;
  const items = stepItems(text, (raw, index) => {
    if (index >= 100) {
      truncated = true;
      return '';
    }
    const read = boundedText(raw, plain);
    truncated ||= read.truncated;
    return read.value;
  });
  const value = items.slice(0, 100).map((item) => {
    const read = clipText(item);
    truncated ||= read.truncated;
    return read.value;
  });
  return { value, truncated: truncated || items.length > 100 };
}

export function journeySteps(columns: string[], row: string[]): SavedRead<string[]> {
  let result: SavedRead<string[]> = { value: [], truncated: false };
  for (const [at, column] of columns.entries()) {
    if (!/^steps$/i.test(column)) continue;
    if (result.value.length === 100) {
      result.truncated ||= Boolean(row[at]);
      continue;
    }
    const input = clipText(row[at] ?? '');
    const joined = appendLines(result.value, journeyStepItems(input.value));
    result = {
      value: joined.value,
      truncated: result.truncated || input.truncated || joined.truncated,
    };
  }
  return result;
}
