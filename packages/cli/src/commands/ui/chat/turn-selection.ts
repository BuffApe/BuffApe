import type { AgentChoice, AgentId, ChosenItem, WORK } from '@buffcore/contracts/workbench';
import { askInstructions, askReporter, type Waiting } from './ask-person.ts';
import {
  autoInstructions,
  choiceReporter,
  choiceText,
  newTurnChoice,
  startedChoice,
} from './auto-choice.ts';
import { forYouReporter } from './for-you-lines.ts';
import { newLaunchId } from './launch-ids.ts';
import { TranslatedChatError } from './prompt.ts';
import { acceptChoice, supportedChoices } from './supported-choices.ts';
import { type AgentOverrides, modelForAgent, unsupportedEffort } from './turn-overrides.ts';
import type { Active } from './turn-state.ts';

/** Main's existing identifiers only. No provider catalog or working-copy values. */
function modelCandidates(run: Active, agent: AgentId): string[] {
  return Object.entries(run.settings?.model ?? {})
    .filter(
      ([work, model]) =>
        run.settings?.modelAgent?.[work as (typeof WORK)[number]] === agent &&
        modelForAgent(agent, model) === model,
    )
    .map(([, model]) => model);
}

export function prepareSelection(run: Active, agent: AgentId, effective?: AgentChoice) {
  const { chat, settings } = run;
  const requested: AgentOverrides =
    chat.work === 'loop'
      ? {}
      : {
          model: settings?.model?.[chat.work],
          effort: settings?.effort?.[chat.work],
        };
  const version = run.found?.find((found) => found.id === agent)?.version;
  const supported = supportedChoices(agent, version, modelCandidates(run, agent));
  const record = newTurnChoice(agent, requested);
  const launchId = newLaunchId();
  const anchor = run.retryNotice ?? (run.fallback ? chat.messages.at(-1) : run.accepted);
  if (anchor) anchor.turn = record;
  const choice = { model: effective?.model, effort: effective?.effort };
  run.selection = {
    launchId,
    record,
    choice,
    supported,
    instructions: autoInstructions(requested, supported, launchId) + askInstructions(launchId),
  };
  const accepted = acceptChoice(agent, version, choice, {});
  if (!accepted.ok) record.reason = accepted.reason;
  // Adapters without flags retain M14a's explicit default notice and no fake used values.
  if (!accepted.ok && accepted.reason !== 'choices.noFlags') {
    throw new TranslatedChatError(
      unsupportedEffort(agent, choice.effort, run.found ?? []) ?? choiceText(accepted.reason),
    );
  }
}

export type TurnSelection = {
  /** Private, per launch: never part of a turn record, response or log. */
  launchId: string;
  record: ReturnType<typeof newTurnChoice>;
  choice: AgentOverrides;
  supported: ReturnType<typeof supportedChoices>;
  instructions: string;
  /** The questions this launch's own reply asked the person, if any. */
  asked?: Waiting;
  /** Taught the for-you lines (Autopilot, planning or design): only then are they recorded. */
  forYou?: boolean;
  /** What this launch's own replies said it chose for the person, if anything. */
  chosen?: ChosenItem[];
};

export function startSelection(run: Active): ((text: string) => void) | undefined {
  const selection = run.selection;
  if (!selection) return;
  startedChoice(selection.record, selection.choice, selection.supported);
  const asked = askReporter(selection);
  const chose = forYouReporter(selection);
  const ask = (text: string) => {
    asked(text);
    chose(text);
  };
  if (selection.record.model.requested !== 'auto' && selection.record.effort.requested !== 'auto')
    return ask;
  const choice = choiceReporter(selection.record, selection.supported, selection.launchId);
  return (text) => {
    choice(text);
    ask(text);
  };
}
