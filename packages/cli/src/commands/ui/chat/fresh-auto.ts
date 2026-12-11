// On Autopilot the studio itself fixes a second look's findings: it sends every open finding to the
// step's chat as one turn, in the words the page's Fix sends, marks them taken and records when on
// the review (`auto`). It acts for the person whose turn or press started the look, as Autopilot's
// save does; with no such person, or once the level is no longer Autopilot, the findings wait for
// the person and the chat says why. While any turn holds the chat's folder they wait, and go when
// a turn ends; a fix turn that fails without doing anything gives them back to the person.
import type {
  Attachment,
  Chat,
  FreshFinding,
  FreshReview,
  ReviewStep,
} from '@buffcore/contracts/workbench';
import { effectiveLevel } from '../../agents-file.ts';
import { AutoAsk, autoPerson } from '../autopilot-person.ts';
import { freshText, freshWords, reviewedChat } from './fresh-prompts.ts';
import type { FreshStore } from './fresh-store.ts';
import type { TurnPerson } from './person.ts';
import { message } from './store.ts';
import { holds } from './turn-owner.ts';
import { keepQuestionsFor } from './turn-reserve.ts';
import { workingTree } from './worktree.ts';

/** Who started a look, and whether on Autopilot: its findings are sent with their authority. */
export type Trigger = { person?: TurnPerson; locale?: string; auto: boolean };

/** How a chat's turn ended, as the auto fix needs it. */
export type TurnEnd = {
  /** The turn carried second-look findings. */
  fromFresh: boolean;
  /** It ended failed or stopped without an edit or write tool call: its findings go back. */
  idle: boolean;
};
/** An auto fix on its way: which findings, sent when. */
type Sent = { step: ReviewStep; at: string; ids: string[] };

/** The studio's chats, as the auto fix reads and sends to them (the ChatEngine). */
export interface FixChats {
  all(): Chat[];
  /** The running turns, by the folder each holds. */
  active: ReadonlyMap<string, { chat: { id: string } }>;
  store: { saveRetry(chat: Chat): void };
  send(
    id: string,
    text: string,
    attachments: Attachment[],
    contained: boolean,
    person: Partial<TurnPerson> & { locale?: string; fromFresh?: boolean },
  ): Promise<boolean | null>;
}

/** The findings nobody answered yet, of a finished look Autopilot has not sent. */
export const openFindings = (review: FreshReview | undefined): FreshFinding[] =>
  review?.state === 'done' && !review.auto ? review.findings.filter((f) => !f.answer) : [];

/** The step's latest chat, by its last message. */
export const latest = (chats: Chat[]) =>
  chats.reduce<Chat | undefined>(
    (last, chat) =>
      !last || (chat.messages.at(-1)?.at ?? '') > (last.messages.at(-1)?.at ?? '') ? chat : last,
    undefined,
  );

/** The page's Fix message: the same words, then each finding on its own line. */
export const fixMessage = (findings: readonly { text: string }[], locale?: string) =>
  [
    freshWords(locale, 'fresh.fix', { count: findings.length }),
    ...findings.map((f) => `- ${f.text}`),
  ].join('\n');

export class AutoFix {
  private chats?: FixChats;
  /** Findings that wait for their step's busy chat, with the look's trigger. */
  private readonly waiting = new Map<ReviewStep, Trigger>();
  /** Fix turns sent, by chat, until their turn ends. */
  private readonly sending = new Map<string, Sent>();

  private readonly root: string;
  private readonly store: FreshStore;
  constructor(root: string, store: FreshStore) {
    this.root = root;
    this.store = store;
  }

  connect(chats: FixChats): void {
    this.chats = chats;
  }

  /** A look ended with findings, or a turn found some left: send them on Autopilot. */
  offer(step: ReviewStep, trigger: Trigger): void {
    const chats = this.chats;
    const review = this.store.review(step);
    const open = openFindings(review);
    if (!chats || !review || !open.length) return;
    const auto = effectiveLevel(this.root) === 'auto';
    // Below Autopilot the findings wait for the person, as ever.
    if (!auto && !trigger.auto) return;
    const chat = latest(chats.all().filter((one) => reviewedChat(one, step)));
    if (!chat) return;
    const why = auto ? this.refusal(trigger.person) : freshText('fresh.autoOff');
    if (why) {
      this.waiting.delete(step);
      this.note(chat, freshText('fresh.autoLeft', { reason: why }));
      return;
    }
    // Planning chats share the product's folder: any turn running in it refuses the send.
    const tree = workingTree(this.root, chat);
    if (chat.state === 'running' || holds(chats, chat.id) || chats.active.has(tree)) {
      this.waiting.set(step, trigger);
      return;
    }
    this.waiting.delete(step);
    this.send(chats, chat, step, review, open, trigger);
  }

  /**
   * A turn ended: a fix turn that failed without doing anything gives its findings back; findings
   * that waited go once the folder is free (offer checks again), if still Autopilot's.
   */
  ended(chatId: string, end?: TurnEnd): void {
    const sent = this.sending.get(chatId);
    if (sent && end?.fromFresh) {
      this.sending.delete(chatId);
      if (end.idle) this.giveBack(chatId, sent);
    }
    for (const [step, trigger] of this.waiting) setImmediate(() => this.offer(step, trigger));
  }

  /** Did Autopilot take any of these findings? Then a person's answer would fix them twice. */
  took(step: ReviewStep, ids: string | readonly string[]): boolean {
    const review = this.store.review(step);
    const wanted = typeof ids === 'string' ? [ids] : ids;
    return (
      !!review?.auto && review.findings.some((f) => wanted.includes(f.id) && f.answer === 'taken')
    );
  }

  private refusal(person: TurnPerson | undefined): string | undefined {
    try {
      autoPerson(this.root, person, 'build');
      return;
    } catch (error) {
      // Only reading the Git email throws anything else.
      return error instanceof AutoAsk ? error.message : freshText('fresh.autoEmail');
    }
  }

  private note(chat: Chat, text: string): void {
    message(chat, 'system', text);
    this.chats?.store.saveRetry(chat);
  }

  /** The findings go back to the person, untaken, when the fix turn never ran. */
  private undo({ step, at, ids }: Sent): void {
    const now = this.store.review(step);
    if (now?.auto?.at !== at) return;
    for (const finding of now.findings) if (ids.includes(finding.id)) delete finding.answer;
    const { auto: _auto, ...rest } = now;
    this.store.saveReview(step, rest);
  }

  private giveBack(chatId: string, sent: Sent): void {
    this.undo(sent);
    const chat = this.chats?.all().find((one) => one.id === chatId);
    if (chat) this.note(chat, freshText('fresh.autoFailed'));
  }

  /** Taken and recorded before the send, so a person's press cannot start a second fix turn. */
  private send(
    chats: FixChats,
    chat: Chat,
    step: ReviewStep,
    review: FreshReview,
    open: FreshFinding[],
    trigger: Trigger,
  ): void {
    const at = new Date().toISOString();
    for (const finding of open) finding.answer = 'taken';
    this.store.saveReview(step, { ...review, auto: { at } });
    const { signal: _signal, mergeSignal: _merge, ...person } = trigger.person ?? {};
    const locale = trigger.locale ?? trigger.person?.identity.viewer.locale;
    const text = fixMessage(open, locale);
    const sent: Sent = { step, at, ids: open.map((f) => f.id) };
    this.sending.set(chat.id, sent);
    const refused = () => this.sending.get(chat.id) === sent && this.sending.delete(chat.id);
    // Its reserve keeps the person's open questions: the fix answers none of them.
    const unmark = keepQuestionsFor(chat.id);
    chats.send(chat.id, text, [], false, { ...person, locale, fromFresh: true }).then(
      (started) => {
        unmark();
        if (started || !refused()) return;
        this.undo(sent);
        // A turn that started first: send once it ends.
        if (started === false) this.waiting.set(step, trigger);
      },
      () => {
        unmark();
        if (refused()) this.giveBack(chat.id, sent);
      },
    );
  }
}
