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
  FreshReply,
  FreshStep,
  ReviewStep,
} from '@buffcore/contracts/workbench';
import { parseAgentsFile } from '../../agents-file.ts';
import { type Start, stopTree } from '../runner.ts';
import { type CritiqueSource, CritiqueTurns, keep } from './fresh-critique.ts';
import { type FreshLaunch, type FreshRun, runFresh, stopFresh } from './fresh-launch.ts';
import { parseFindings, reviewPrompt, reviewStepOf, stepChoice } from './fresh-prompts.ts';
import { prototypeTurn } from './fresh-report.ts';
import { FreshStore } from './fresh-store.ts';
import { hostLaunched } from './host-launched.ts';

type Choice = Pick<FreshLaunch, 'model' | 'effort'>;

export class FreshLooks {
  readonly store: FreshStore;
  private readonly root: string;
  private readonly start: Start;
  private readonly stop: typeof stopTree;
  private readonly runs = new Map<ReviewStep, FreshRun>();
  /** A step whose files changed again while its review ran: read once more after it. */
  private readonly again = new Map<ReviewStep, Choice>();
  private readonly critiques: CritiqueTurns;
  private closed = false;

  constructor(root: string, start: Start, stop = stopTree) {
    this.root = root;
    this.store = new FreshStore(root);
    keep(() => this.store.recover());
    this.start = start;
    this.stop = stop;
    this.critiques = new CritiqueTurns(root, start, stop, this.store, () => this.settings());
  }

  private settings(): AgentsFile | undefined {
    try {
      return parseAgentsFile(readFileSync(join(this.root, 'plan', 'agents.md'), 'utf8'));
    } catch {
      return undefined;
    }
  }

  /**
   * A turn ended: a planning step that wrote its own files gets a review; a Prototype turn that
   * took a passing full snapshot since `startedAt` gets the critique.
   */
  afterTurn(chat: Chat, firstMessage: number, startedAt?: number): void {
    if (this.closed) return;
    if (prototypeTurn(chat) && startedAt !== undefined) void this.critiques.afterTurn(startedAt);
    const step = reviewStepOf(chat, firstMessage);
    if (!step || chat.agent !== 'claude') return;
    if (this.settings()?.review === false) return;
    const choice = stepChoice(chat);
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
      if (next) this.review(step, next);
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

  /** Take or Leave one finding; false when the step has no such finding. */
  answer(step: ReviewStep, id: string, answer: 'take' | 'leave'): boolean {
    const review = this.store.review(step);
    const finding = review?.findings.find((item) => item.id === id);
    if (!review || !finding) return false;
    finding.answer = answer === 'take' ? 'taken' : 'left';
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
