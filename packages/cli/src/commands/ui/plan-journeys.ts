import type { PlanFacts } from '@buffcore/contracts/workbench';
import { journeyDetail, journeySteps, mergeJourneyDetail } from './plan-details.ts';
import { plain, withoutComments } from './plan-files.ts';
import { appendLines, clipText, savedBudget } from './plan-limits.ts';

function cells(line: string): string[] {
  const row: string[] = [];
  let start = 0;
  for (const token of line.matchAll(/\\[\\|]|\|/g)) {
    if (token[0] !== '|') continue;
    row.push(
      line
        .slice(start, token.index)
        .replace(/\\([\\|])/g, '$1')
        .trim(),
    );
    start = token.index + 1;
  }
  return row.slice(1);
}

export function parseJourneys(text: string): PlanFacts['journeys'] {
  const groups: PlanFacts['journeys'] = [];
  const byRole = new Map<string, PlanFacts['journeys'][number]>();
  const detailsByRole = new Map<string, Map<string, ReturnType<typeof journeyDetail>>>();
  let columns: string[] = [];
  const prefix = clipText(text, savedBudget);
  // Do not parse a row cut by the file bound or a comment crossing that bound.
  const complete = prefix.truncated
    ? prefix.value.slice(0, prefix.value.lastIndexOf('\n') + 1)
    : prefix.value;
  let remaining = withoutComments(complete).length;
  for (const line of withoutComments(text).split('\n')) {
    const inPrefix = remaining >= line.length;
    remaining = Math.max(0, remaining - line.length - 1);
    if (!line.trim().startsWith('|')) {
      columns = [];
      continue;
    }
    const row = cells(line);
    if (row.includes('Journey') && row.includes('Actor')) {
      columns = row;
      continue;
    }
    const name = plain(row[columns.indexOf('Journey')] ?? '');
    const role = plain(row[columns.indexOf('Actor')] ?? '');
    if (!columns.length || !name || !role || /^[-:]+$/.test(name)) continue;
    const where = plain(
      row[columns.findIndex((column) => /^(where|surface)$/i.test(column))] ?? '',
    );
    const groupKey = JSON.stringify([role, where]);
    const group = byRole.get(groupKey);
    const next: PlanFacts['journeys'][number] = group ?? { role, where, names: [] };
    const known =
      detailsByRole.get(groupKey) ?? new Map<string, ReturnType<typeof journeyDetail>>();
    if (!known.has(name)) {
      next.names.push(name);
      known.set(name, undefined);
    }
    const previous = next.steps && Object.hasOwn(next.steps, name) ? next.steps[name] : [];
    const steps =
      inPrefix && (previous?.length ?? 0) < 100
        ? journeySteps(columns, row)
        : {
            value: [],
            truncated: columns.some((column, at) => /^steps$/i.test(column) && Boolean(row[at])),
          };
    const joined = appendLines(previous, steps.value);
    if (joined.value.length) {
      // A saved name may be "__proto__"; define a data property without copying the whole map.
      next.steps ??= {};
      Object.defineProperty(next.steps, name, {
        value: joined.value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    const existing = known.get(name);
    if (!inPrefix) {
      if (existing) existing.truncated = true;
      else if ((next.details?.length ?? 0) < 100 && name.length <= 4000) {
        const detail = { name, truncated: true };
        next.details ??= [];
        next.details.push(detail);
        known.set(name, detail);
      } else next.detailsTruncated = true;
    } else if (existing || ((next.details?.length ?? 0) < 100 && name.length <= 4000)) {
      let detail = journeyDetail(columns, row, name, false, existing);
      if (steps.truncated || joined.truncated) detail = { ...detail, name, truncated: true };
      if (detail) {
        if (existing) mergeJourneyDetail(existing, detail);
        else {
          next.details ??= [];
          next.details.push(detail);
          known.set(name, detail);
        }
      }
    } else next.detailsTruncated = true;
    if (!group) {
      groups.push(next);
      byRole.set(groupKey, next);
      detailsByRole.set(groupKey, known);
    }
  }
  return groups;
}
