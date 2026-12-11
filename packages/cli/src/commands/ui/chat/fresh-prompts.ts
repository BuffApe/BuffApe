// What a fresh turn is asked, and how its answer is read: the review's findings (at most seven, one
// sentence each; anything malformed is dropped quietly) and the critique's Markdown.
import {
  type Chat,
  FINDING_LENGTH,
  MAX_FINDINGS,
  REVIEW_STEPS,
  type ReviewStep,
  stepOwnsFile,
  stepSaveFiles,
} from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { en } from './fresh.en.ts';
import { es } from './fresh.es.ts';
import { isPlanning } from './permissions.ts';
import { writtenFiles } from './turn-scenes.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
/** The words in the person's language when known (en or es), else the studio's own. */
export const freshWords = (
  locale: string | undefined,
  key: string,
  values?: Record<string, unknown>,
) =>
  messages.t(
    matchLocale(
      (locale || process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
        .replace('_', '-')
        .split('.')[0],
      messages.locales,
    ),
    key,
    values,
  );
const t = (key: string, values?: Record<string, unknown>) => freshWords(undefined, key, values);

/** A review step whose turn just wrote one of its own files, by the turn's own edit calls. */
export function reviewStepOf(chat: Chat, firstMessage: number): ReviewStep | undefined {
  const step = REVIEW_STEPS.find((name) => name === chat.page);
  if (!step || chat.change || !isPlanning(chat.work) || chat.title !== step) return;
  const written = [...writtenFiles(chat, firstMessage)];
  return written.some((file) => stepOwnsFile(step, file)) ? step : undefined;
}

/** A chat whose turns get the review: the step's own planning chat, with Claude Code. */
export const reviewedChat = (chat: Chat, step: ReviewStep): boolean =>
  chat.page === step &&
  chat.title === step &&
  !chat.change &&
  isPlanning(chat.work) &&
  chat.agent === 'claude';

/** The step's last recorded model and effort, as its own turn asked for them. */
export function stepChoice(chat: Chat) {
  const turn = chat.messages.findLast((message) => message.turn)?.turn;
  const model = turn?.model.requested ?? undefined;
  const effort = turn?.effort.requested ?? undefined;
  return {
    ...(model && model !== 'auto' ? { model } : {}),
    ...(effort && effort !== 'auto' ? { effort } : {}),
  };
}

const files = (steps: readonly ReviewStep[]) =>
  steps.flatMap((step) => stepSaveFiles[step]).join(', ') || t('fresh.none');

export function reviewPrompt(step: ReviewStep): string {
  const earlier = REVIEW_STEPS.slice(0, REVIEW_STEPS.indexOf(step));
  const shape = JSON.stringify({ findings: [t('fresh.example')] });
  return `${t('fresh.review', { step, files: files([step]), earlier: files(earlier) })}\n${shape}\n${t('fresh.reviewLimit')}\n`;
}

export function critiquePrompt(report: string | undefined): string {
  return `${t('fresh.critique', { report: report ? `${report}/report.json` : 'prototype/snapshots/' })}\n`;
}

/** The findings in a reviewer's answer: one JSON object, perhaps fenced; else none. */
export function parseFindings(text: string): string[] | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return;
  let value: unknown;
  try {
    value = JSON.parse(text.slice(start, end + 1));
  } catch {
    return;
  }
  const list = (value as { findings?: unknown } | null)?.findings;
  if (!Array.isArray(list)) return;
  const findings = list
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter((item) => item.length > 0 && item.length <= FINDING_LENGTH)
    .slice(0, MAX_FINDINGS);
  // Findings that were all malformed are no answer, never a clean read.
  return list.length && !findings.length ? undefined : findings;
}

/** The report's shape in the ape-critique skill: its title and the sections it always has. */
const CRITIQUE_SECTIONS = [/^## Scores\b/m, /^## Keep\b/m, /^## Fix\b/m];

/**
 * The critique's Markdown, without a fence the agent may have wrapped it in; none unless it has
 * the skill's shape (a reply such as "I couldn't write the file" is not a critique).
 */
export function critiqueText(text: string): string | undefined {
  const fenced = /^```(?:markdown|md)?\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text.trim());
  const body = (fenced?.[1] ?? text).trim();
  if (!/^# Critique\b/.test(body) || !CRITIQUE_SECTIONS.every((section) => section.test(body)))
    return;
  return `${body.slice(0, 200_000)}\n`;
}

/** The fresh turns' words for the studio's own answers, such as a route's refusal. */
export const freshText = t;

/** Why a fresh turn's answer was dropped: the secret file it quoted, never the value. */
export const secretNote = (file: string) => t('fresh.secret', { file });
