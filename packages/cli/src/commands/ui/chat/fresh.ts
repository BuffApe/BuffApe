// Fresh agents' turns (0.8.43). After a planning step's turn writes the step's files, a fresh,
// read-only reviewer reads the step; after a passing full prototype snapshot, a fresh turn writes
// the critique (fresh-critique.ts). Neither is a chat: neither holds the step's tree, its session
// or its Save.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  AgentsFile,
  Chat,
  FreshFinding,
  FreshReply,
  FreshStep,
  ReviewStep,
} from '@buffcore/contracts/workbench';
import { effectiveLevel, parseAgentsFile } from '../../agents-file.ts';
import { type Start, stopTree } from '../runner.ts';
import { AutoFix, type FixChats, openFindings, type Trigger, type TurnEnd } from './fresh-auto.ts';
import { type CritiqueSource, CritiqueTurns, keep } from './fresh-critique.ts';
import { type FreshLaunch, type FreshRun, runFresh, stopFresh } from './fresh-launch.ts';
import { parseFindings, reviewPrompt, reviewStepOf, stepChoice } from './fresh-prompts.ts';
import { prototypeTurn } from './fresh-report.ts';
import { FreshStore } from './fresh-store.ts';
import { hostLaunched } from './host-launched.ts';
import type { TurnPerson } from './person.ts';

export type Choice = Pick<FreshLaunch, 'model' | 'effort'>;
/** The person whose turn or press asked for a look, and the language they read. */
export type Who = { person?: TurnPerson; locale?: string };

export class FreshLooks {
  readonly store: FreshStore;
  private readonly root: string;
  private readonly start: Start;
  private readonly stop: typeof stopTree;
  private readonly runs = new Map<ReviewStep, FreshRun>();
  /** A step whose files changed again while its review ran: read once more after it. */
  private readonly again = new Map<ReviewStep, Choice>();
  /** Who asked for each step's latest look: on Autopilot its findings are sent for them. */
  private readonly triggers = new Map<ReviewStep, Trigger>();
  private readonly fix: AutoFix;
  private readonly critiques: CritiqueTurns;
  private closed = false;

  constructor(root: string, start: Start, stop = stopTree) {
    this.root = root;
    this.store = new FreshStore(root);
    keep(() => this.store.recover());
    this.start = start;
    this.stop = stop;
    this.critiques = new CritiqueTurns(root, start, stop, this.store, () => this.settings());
    this.fix = new AutoFix(root, this.store);
  }

  /** The studio's chats: on Autopilot, a look's findings are sent to the step's own. */
  connect(chats: FixChats): void {
    this.fix.connect(chats);
  }

  private settings(): AgentsFile | undefined {
    try {
      return parseAgentsFile(readFileSync(join(this.root, 'plan', 'agents.md'), 'utf8'));
    } catch {
      return undefined;
    }
  }

  /**
   * A turn ended: a planning step that wrote its own files gets a review, unless the turn carried a
   * finding the person took from the last one (`fromFresh`), which would replace the findings they
   * have not answered yet; a Prototype turn that took a passing full snapshot since `startedAt`
   * gets the critique. On Autopilot a step gets one look: findings still open are sent instead, and
   * a step that already had a finished look gets none.
   */
  afterTurn(
    chat: Chat,
    firstMessage: number,
    startedAt?: number,
    fromFresh = false,
    who: Who = {},
  ): void {
    if (this.closed) return;
    if (prototypeTurn(chat) && startedAt !== undefined) void this.critiques.afterTurn(startedAt);
    const step = reviewStepOf(chat, firstMessage);
    if (!step || chat.agent !== 'claude' || fromFresh) return;
    if (this.settings()?.review === false) return;
    if (effectiveLevel(this.root) !== 'auto') {
      this.queue(step, stepChoice(chat));
      return;
    }
    const trigger = { ...who, auto: true };
    const review = this.store.review(step);
    if (openFindings(review).length) this.fix.offer(step, trigger);
    else if (this.runs.has(step)) this.triggers.set(step, trigger);
    else if (review?.state !== 'done') this.queue(step, stepChoice(chat), trigger);
  }

  /** The page's "Look again": a review of the step on demand, as after a turn. */
  lookAgain(step: ReviewStep, choice: Choice, who: Who = {}): 'started' | 'off' | 'closing' {
    if (this.closed) return 'closing';
    if (this.settings()?.review === false) return 'off';
    this.queue(step, choice, { ...who, auto: effectiveLevel(this.root) === 'auto' });
    return 'started';
  }

  /** A chat's turn ended: findings Autopilot holds for it go now. */
  ended(chatId: string, end?: TurnEnd): void {
    if (!this.closed) this.fix.ended(chatId, end);
  }

  /** Did Autopilot already take any of these findings? */
  autoTook(step: ReviewStep, ids: string | readonly string[]): boolean {
    return this.fix.took(step, ids);
  }

  /** One review of a step at a time: a step asked for again while it runs is read once more after. */
  private queue(step: ReviewStep, choice: Choice, trigger?: Trigger): void {
    if (trigger) this.triggers.set(step, trigger);
    else this.triggers.delete(step);
    if (this.runs.has(step)) this.again.set(step, choice);
    else this.review(step, choice);
  }

  private review(step: ReviewStep, choice: Choice): void {
    const record = { agent: 'claude' as const, at: new Date().toISOString(), findings: [] };
    keep(() => this.store.saveReview(step, { ...record, state: 'running' }));
    const run = runFresh(this.start, {
      folder: this.root,
      prompt: reviewPrompt(step),
      host: hostLaunched(this.root),
      ...choice,
    });
    this.runs.set(step, run);
    void run.result.then(({ text, seconds }) => {
      this.runs.delete(step);
      if (this.closed) return;
      const found = text === undefined ? undefined : parseFindings(text);
      const findings = (found ?? []).map((finding) => ({ id: randomUUID(), text: finding }));
      const state = found ? 'done' : 'failed';
      keep(() => this.store.saveReview(step, { ...record, state, seconds, findings }));
      const next = this.again.get(step);
      this.again.delete(step);
      if (next) {
        this.review(step, next);
        return;
      }
      const trigger = this.triggers.get(step);
      this.triggers.delete(step);
      if (findings.length) keep(() => this.fix.offer(step, trigger ?? { auto: false }));
    });
  }

  /** A full studio snapshot passed: the critique runs once per report, as its own turn. */
  afterSnapshot(source: CritiqueSource, report?: string): boolean {
    return this.critiques.after(source, report);
  }

  read(step: FreshStep): FreshReply {
    if (step === 'prototype') {
      const critique = this.store.critique();
      return critique ? { critique } : {};
    }
    const review = this.store.review(step);
    return review ? { review } : {};
  }

  /** Take or Leave one finding or several, all or none: false when the step lacks any of them. */
  answer(step: ReviewStep, ids: string | readonly string[], answer: 'take' | 'leave'): boolean {
    const review = this.store.review(step);
    const wanted = typeof ids === 'string' ? [ids] : ids;
    const found = wanted
      .map((id) => review?.findings.find((item) => item.id === id))
      .filter((finding): finding is FreshFinding => finding !== undefined);
    if (!review || found.length !== wanted.length) return false;
    for (const finding of found) finding.answer = answer === 'take' ? 'taken' : 'left';
    this.store.saveReview(step, review);
    return true;
  }

  running(): number {
    return this.runs.size + (this.critiques.running() ? 1 : 0);
  }

  /** The studio is closing: stop every fresh turn; nothing is recorded after. */
  close(): void {
    this.closed = true;
    for (const run of this.runs.values()) stopFresh(run, this.stop);
    this.critiques.close();
  }
}
