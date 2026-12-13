import type { ChildProcess } from 'node:child_process';
import type { Attachment, Chat, FoundAgent, NewChat } from '@buffcore/contracts/workbench';
import { agentFor } from '../../agents-file.ts';
import { agentDiscovery } from '../agent-discovery.ts';
import { type Start, stopTree } from '../runner.ts';
import { AcpTurns, stopAcp } from './acp-input.ts';
import { finishChild, stopChild } from './agent-process.ts';
import { withTranscripts } from './attachments.ts';
import { readUnsavedTurn, type UnsavedTurn } from './change-save-turn.ts';
import { withLinkedPermissions } from './codex-permissions.ts';
import { CodingApprovalRefusal, requireCodingApproval } from './coding-approval.ts';
import { HeldMerges } from './held-merges.ts';
import { launchInput, startCodingTurn } from './launch-input.ts';
import * as orphans from './orphans.ts';
import { type personForTurn, turnOptions, turnPerson } from './person.ts';
import { askPlainAgain } from './plain-words.ts';
import { agentStart } from './process.ts';
import { chatError, chatErrorMessage, t } from './prompt.ts';
import { recordTurnEnd, watchRecordedTurn } from './recorded-turn.ts';
import { stopActiveTurns, waitForTurns } from './shutdown.ts';
import { stepContext } from './step-context.ts';
import { ChatStore, message } from './store.ts';
import type { TurnResult } from './stream.ts';
import { StudioSession } from './studio-session.ts';
import { endTurn, type TurnEnding } from './turn-end.ts';
import { selectTakeover, selectTurnAgent, turnChoices } from './turn-input.ts';
import { reserveTurn } from './turn-reserve.ts';
import { startSelection } from './turn-selection.ts';
import { type Active, type ChatEngineOptions, LOST_TURN } from './turn-state.ts';
import { openWorktree, workingTree } from './worktree.ts';

export type { ChatEngineOptions } from './turn-state.ts';

export class ChatEngine {
  readonly store: ChatStore;
  readonly active = new Map<string, Active>();
  private readonly heldMerges: HeldMerges;
  private readonly attemptedTips = new Map<string, string>();
  private readonly start: Start;
  private readonly kill: typeof stopTree;
  readonly root: string;
  private readonly options: ChatEngineOptions;
  private readonly detect: () => Promise<FoundAgent[]>;
  private closing = false;
  private readonly studio: StudioSession;
  private readonly ending: TurnEnding;
  private readonly acp = new AcpTurns();

  constructor(root: string, options: ChatEngineOptions = {}) {
    this.root = root;
    this.options = turnOptions(options);
    this.store = new ChatStore(root);
    this.heldMerges = new HeldMerges(root, this.store, this.active);
    const launch =
      options.start && options.detect ? options.start : agentStart(root, options.environment);
    this.start = options.start ?? launch;
    this.detect = options.detect ?? (() => agentDiscovery(root, true, launch));
    this.kill = options.stop ?? stopTree;
    this.studio = new StudioSession(root, () => {
      for (const chat of this.store.all()) orphans.recoverTurn(this.store, chat, this.kill);
    });
    this.ending = {
      root,
      store: this.store,
      heldMerges: this.heldMerges,
      attemptedTips: this.attemptedTips,
      acp: this.acp,
      relaunch: (run) => this.relaunch(run),
      takeover: (run) => this.takeover(run),
      finish: (run, failed, unsaved) => this.finish(run, failed, unsaved),
    };
  }

  get ready(): Promise<void> {
    return this.studio.ready;
  }
  async create(body: NewChat): Promise<Chat> {
    await this.ready;
    const { settings, found } = await turnChoices(this.root, this.detect);
    return this.store.create(body, agentFor(body.work, settings, found).agent);
  }
  get(id: string): Chat | null {
    const running = [...this.active.values()].find((run) => run.chat.id === id);
    if (running) {
      if (running.ending) void this.retryClosing(running);
      return running.chat;
    }
    const chat = this.store.get(id);
    return chat && this.studio.acquired() ? orphans.recoverTurn(this.store, chat, this.kill) : chat;
  }
  all(): Chat[] {
    return this.store.all().map((chat) => this.get(chat.id) as Chat);
  }
  /** Why a send to this chat was refused as busy, for the route's answer. */
  busyError(id: string): Promise<Error> {
    const chat = this.store.get(id);
    return orphans.busyError(this.store, this.root, chat ? workingTree(this.root, chat) : '');
  }
  /** Reserve before any await: simultaneous HTTP requests cannot race startup. */
  async send(
    id: string,
    text: string,
    attachments: Attachment[] = [],
    contained = false,
    person?: Parameters<typeof personForTurn>[0] & {
      locale?: string;
      fromFresh?: boolean;
      again?: boolean;
    },
  ): Promise<boolean | null> {
    const { locale, fromFresh, again } = person ?? {};
    const startedAt = Date.now();
    const actor = turnPerson(this.options, person);
    const run = await reserveTurn(
      this.root,
      this.store,
      this.active,
      id,
      withTranscripts(text, attachments),
      contained === true,
      this.closing,
      this.studio.acquired() ? undefined : this.ready,
    );
    if (!run) return run;
    this.heldMerges.supersede(run);
    if (actor) run.person = actor;
    Object.assign(run, { fresh: this.options.fresh, startedAt, locale, fromFresh, again });
    run.firstMessage = run.chat.messages.length;
    if (run.stopped) {
      this.finish(run, false);
      return true;
    }
    const { chat, tree } = run;
    try {
      if (['coding', 'tests', 'fixes'].includes(chat.work) && !chat.change)
        throw chatError('chat.change');
      // Before anything is created: a refused send makes no branch, worktree or install.
      await requireCodingApproval(this.root, chat, run.person);
      run.images = this.store.images(id, attachments);
      await selectTurnAgent(run, this.root, this.detect);
      if (!run.stopped && tree !== workingTree(this.root, { work: 'loop' })) {
        run.install = new AbortController();
        const { signal } = run.install;
        await openWorktree(this.root, chat.change as string, signal, this.options, run.person);
      }
      if (run.stopped) this.finish(run, false);
      else await this.launch(run);
    } catch (error) {
      message(chat, 'system', chatErrorMessage(error));
      this.finish(run, true);
      if (error instanceof CodingApprovalRefusal) throw error;
    }
    return true;
  }
  private launch(run: Active): Promise<void> {
    return withLinkedPermissions(() => this.launchTurn(run));
  }
  private async launchTurn(run: Active): Promise<void> {
    const holder = await orphans.treeHolder(this.store, this.root, run.tree);
    if (run.stopped || this.closing) {
      run.stopped = true;
      return this.finish(run, false);
    }
    if (holder)
      throw holder.known ? chatError('chat.busy') : chatError('chat.held', { id: holder.id });
    const context = await stepContext(run.chat, this.root);
    if (run.stopped || this.closing) {
      run.stopped = true;
      return this.finish(run, false);
    }
    await requireCodingApproval(this.root, run.chat, run.person);
    if (run.stopped || this.closing) return this.finish(run, false);
    this.store.saveRetry(run.chat);
    const save = () => this.store.checkpoint(run.chat);
    const ended = () => run.stopped || this.closing;
    if (!(await this.acp.open(run, this.root, this.options.repo, save, ended))) {
      run.stopped = true;
      return this.finish(run, false);
    }
    const { adapter, input, spec, examples, guard } = launchInput(run, this.root, context, save);
    const child = startCodingTurn(this.start, spec, run, this.options.migrations, examples, guard);
    run.child = child;
    run.launched = true;
    const reported = startSelection(run);
    this.store.checkpoint(run.chat);
    if (
      !(await watchRecordedTurn(
        child,
        adapter,
        run.chat,
        this.store,
        () => run.stopped,
        (result) => this.closed(run, result, child).catch(() => this.finish(run, true)),
        this.kill,
        run.tree,
        reported,
        Boolean(run.retryNotice),
      ))
    )
      return;
    if (run.child === child && !run.stopped) child.stdin?.end(input);
  }
  private async closed(run: Active, result: TurnResult, child: ChildProcess): Promise<void> {
    if (this.active.get(run.tree) !== run) return;
    delete run.child;
    const ending = finishChild(child, this.kill);
    if (ending) {
      run.ending = child;
      if (!(await ending)) {
        this.store.checkpoint(run.chat);
        return;
      }
      if (this.active.get(run.tree) !== run || run.ending !== child) return;
      delete run.ending;
    }
    return endTurn(this.ending, run, result);
  }

  private retryClosing(run: Active): Promise<void> | undefined {
    if (!run.ending) return;
    if (this.store.process(run.chat.id) === null) {
      this.finish(run, true);
      return;
    }
    return this.closed(run, LOST_TURN, run.ending).catch(() => this.finish(run, true));
  }

  private async takeover(run: Active): Promise<boolean> {
    if (!selectTakeover(run)) return false;
    await this.relaunch(run);
    return true;
  }
  private async relaunch(run: Active): Promise<void> {
    try {
      await this.launch(run);
    } catch (error) {
      message(run.chat, 'system', chatErrorMessage(error));
      this.finish(run, true, await readUnsavedTurn(this.root, run));
    }
  }
  private finish(run: Active, failed: boolean, unsaved?: UnsavedTurn): void {
    try {
      run.chat.state = run.stopped ? 'idle' : failed ? 'failed' : 'idle';
      if (run.stopped) message(run.chat, 'system', t('chat.stopped'));
      recordTurnEnd(run, failed || run.stopped, unsaved);
      this.store.checkpoint(run.chat);
    } finally {
      this.active.delete(run.tree);
      this.heldMerges.wake(run);
      askPlainAgain(run, this);
    }
  }

  async stop(id: string, confirm = false): Promise<'confirm' | undefined> {
    const run =
      [...this.active.values()].find((active) => active.chat.id === id) ??
      this.heldMerges.byChat(id);
    if (!run) {
      await this.ready;
      return orphans.forgetUnprovenTurn(this.store, id, this.kill, confirm);
    }
    run.stopped = true;
    run.install?.abort();
    const child = run.child ?? run.ending;
    if (child) await (run.acp ? stopAcp(child, this.kill) : stopChild(child, this.kill));
    if (run.ending) await this.retryClosing(run);
  }
  stopAll(force = false): Promise<void> {
    this.heldMerges.stopAll();
    return stopActiveTurns(this.active.values(), this.kill, (run) => this.retryClosing(run), force);
  }
  async shutdown(): Promise<void> {
    this.closing = true;
    this.heldMerges.close();
    const runs = [...this.active.values()];
    const children = runs.flatMap((run) => run.child ?? run.ending ?? []);
    try {
      await this.stopAll();
      await waitForTurns(children, (child) => stopChild(child, this.kill, true));
      await this.acp.drain(runs); // every ACP turn's check, before the studio lets go
    } finally {
      await this.studio.release();
    }
  }
}
