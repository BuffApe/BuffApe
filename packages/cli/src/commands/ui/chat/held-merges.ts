import { join, resolve } from 'node:path';
import { effectiveLevel } from '../../agents-file.ts';
import { same } from '../../change-merge-clean.ts';
import { ask, type MainDirtyWait, type PauseMerge } from '../autopilot.ts';
import {
  type MainDirtyCheckout,
  mainDirtyCount,
  mainDirtyTimeout,
} from '../autopilot-main-dirty.ts';
import { onMergeEvent } from '../merge-events.ts';
import { mergeHeld, mergeHoldPath, waitForMergeHold } from '../merge-hold.ts';
import type { ChatStore } from './store.ts';
import type { Active } from './turn-state.ts';

interface Ticket {
  run: Active;
  retry: () => Promise<void>;
  signal: AbortSignal;
  dirty?: MainDirtyWait;
  forget: () => void;
}

/** Keep a paused turn's authority in memory, under the same studio ownership and Stop control. */
export class HeldMerges {
  private readonly waiting = new Map<string, Ticket>();
  // A save can finish after the merge door reads status but before its notice is ready.
  private readonly observed = new Map<Active, { checkout: MainDirtyCheckout; woke?: number }>();
  private readonly queued = new Map<Ticket, number | undefined>();
  private readonly root: string;
  private readonly store: ChatStore;
  private readonly active: Map<string, Active>;
  private readonly unlisten: () => void;
  private holdFile?: string;
  private resuming = false;
  private checking = false;
  private replaying?: Active;

  constructor(root: string, store: ChatStore, active: Map<string, Active>) {
    this.root = root;
    this.store = store;
    this.active = active;
    this.unlisten = onMergeEvent((event, path) => {
      const matches = (checkout: MainDirtyCheckout) =>
        event === 'hold'
          ? this.holdFile && same(this.holdFile, path)
          : same(resolve(path), resolve(this.root)) ||
            same(resolve(path), join(checkout.path, checkout.offset));
      const runs = new Set<Active>();
      for (const [run, { checkout }] of this.observed) if (matches(checkout)) runs.add(run);
      for (const { run, dirty } of this.waiting.values())
        if (dirty && matches(dirty.checkout)) runs.add(run);
      if (!runs.size) return;
      if (event === 'save') this.wake();
      else if (event === 'hold' || effectiveLevel(this.root) !== 'auto')
        for (const run of runs) run.install?.abort();
    });
  }

  byChat(id: string): Active | undefined {
    return [...this.waiting.values()].find(({ run }) => run.chat.id === id)?.run;
  }

  stopAll(): void {
    for (const { run } of this.waiting.values()) run.install?.abort();
  }

  close(): void {
    this.unlisten();
    this.stopAll();
  }

  supersede(run: Active): void {
    const ticket = this.waiting.get(run.tree);
    if (ticket?.dirty) ticket.run.install?.abort();
  }

  pause(run: Active, onPark: () => void): PauseMerge {
    const park: PauseMerge = (retry, dirty) => {
      onPark();
      this.park(run, retry, dirty);
    };
    park.observeDirty = (checkout, holdFile) => {
      this.holdFile = holdFile;
      this.observed.set(run, { checkout });
    };
    return park;
  }

  park(run: Active, retry: () => Promise<void>, dirty?: MainDirtyWait): void {
    const stop = run.install?.signal;
    const host = dirty && run.person?.mergeSignal;
    const signal = stop && host ? AbortSignal.any([stop, host]) : stop;
    if (!signal || signal.aborted) return;
    if (dirty) {
      this.holdFile ??= mergeHoldPath(this.root);
      if (mergeHeld(this.holdFile) || effectiveLevel(this.root) !== 'auto') return;
    }
    const previous = this.waiting.get(run.tree);
    if (previous?.run !== run) previous?.run.install?.abort();
    else previous.forget();
    const ticket: Ticket = { run, retry, signal, dirty, forget: () => this.forget(ticket) };
    signal.addEventListener('abort', ticket.forget, { once: true });
    this.waiting.set(run.tree, ticket);
    if (dirty) {
      // Close the gap before observation began. A replay from this read cannot start another one.
      if (this.replaying !== run) this.queued.set(ticket, undefined);
      this.checkQueued();
    } else
      void this.resumeAfterHold(ticket)
        .finally(ticket.forget)
        .catch(() => {});
  }

  /** A completed turn can wake older work. Its own refusal waits for a later event. */
  wake(finished?: Active): void {
    if (finished) this.finishObservation(finished);
    const at = Date.now();
    for (const observation of this.observed.values()) observation.woke = at;
    for (const ticket of this.waiting.values())
      if (ticket.dirty && ticket.run !== finished && !this.active.has(ticket.run.tree))
        this.queued.set(ticket, at);
    this.checkQueued();
  }

  private finishObservation(run: Active) {
    const at = this.observed.get(run)?.woke;
    if (at !== undefined) {
      const ticket = this.waiting.get(run.tree);
      if (ticket?.run === run && ticket.dirty) this.queued.set(ticket, at);
    }
    this.observed.delete(run);
  }

  private forget(ticket: Ticket) {
    ticket.signal.removeEventListener('abort', ticket.forget);
    this.queued.delete(ticket);
    if (this.waiting.get(ticket.run.tree) === ticket) this.waiting.delete(ticket.run.tree);
  }

  private checkQueued() {
    if (this.checking || this.resuming || !this.queued.size) return;
    const tickets = [...this.queued].filter(([{ run }]) => !this.active.has(run.tree));
    if (!tickets.length) return;
    for (const [ticket] of tickets) this.queued.delete(ticket);
    this.checking = true;
    void this.recheck(tickets)
      .finally(() => {
        this.checking = false;
        this.checkQueued();
      })
      .catch(() => {});
  }

  private async recheck(tickets: [Ticket, number | undefined][]) {
    const reads = new Map<string, Promise<number | undefined>>();
    for (const [ticket, at] of tickets) {
      if (!ticket.dirty || !this.isWaiting(ticket) || this.active.has(ticket.run.tree)) continue;
      const { checkout, until } = ticket.dirty;
      const key = join(checkout.path, checkout.offset);
      const read = reads.get(key) ?? mainDirtyCount(checkout).catch(() => undefined);
      reads.set(key, read);
      const count = await read;
      if (count === undefined || !this.isWaiting(ticket)) continue;
      if (mergeHeld(this.holdFile) || effectiveLevel(this.root) !== 'auto') {
        ticket.run.install?.abort();
        continue;
      }
      if (count === 0) {
        if (at === undefined) this.replaying = ticket.run;
        try {
          await this.resume(ticket);
        } finally {
          this.replaying = undefined;
        }
      } else if (at !== undefined && at >= until)
        await this.resume(ticket, () => ask(ticket.run, this.store, mainDirtyTimeout(count)));
    }
  }

  private isWaiting(ticket: Ticket) {
    return this.waiting.get(ticket.run.tree) === ticket && !ticket.signal.aborted;
  }

  private async resumeAfterHold(ticket: Ticket) {
    const { run, signal } = ticket;
    const blocked = () => this.resuming || this.checking || this.active.has(run.tree);
    do {
      if (!(await waitForMergeHold(this.root, signal, blocked))) return;
    } while (blocked());
    await this.resume(ticket);
  }

  private async resume(ticket: Ticket, retry: () => void | Promise<void> = ticket.retry) {
    const { run, signal } = ticket;
    if (signal.aborted || this.waiting.get(run.tree) !== ticket || this.active.has(run.tree))
      return;
    const chat = this.store.get(run.chat.id);
    if (chat?.state !== 'idle') {
      ticket.forget();
      return;
    }
    run.chat = chat;
    this.resuming = true;
    this.active.set(run.tree, run);
    ticket.forget();
    try {
      await retry();
    } finally {
      this.resuming = false;
      this.active.delete(run.tree);
      this.finishObservation(run);
      this.checkQueued();
    }
  }
}
