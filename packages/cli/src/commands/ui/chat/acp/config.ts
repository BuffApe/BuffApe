/**
 * The session's mode and settings, set by the studio after every session start: the model and
 * thought level first, then the mode last, so nothing the agent does on a setting leaves it in a
 * mode that skips its prompts. The mode is chosen in `modes.ts`; what is in effect, and whether it
 * is known to ask (`modeAsks`), is the mode tracker's (`tracker.ts`), fed every result here.
 * Settings go through `session/set_config_option`; only the mode falls back to `session/set_mode`.
 * Never launch flags. Plain Node only.
 */
import {
  type ClientContext,
  methods,
  type SessionConfigOption,
  type SessionConfigSelectOption,
} from '@agentclientprotocol/sdk';
import type { AcpConfig } from './lines.ts';
import { chooseMode, foldMode, isAsking, shownMode } from './modes.ts';
import type { AcpQuirk } from './quirks.ts';
import { authRequired, type OpenSession, type Step, TurnFailure } from './session.ts';
import type { AcpSpec } from './spec.ts';
import type { ModeTracker } from './tracker.ts';

type Select = SessionConfigOption & { type: 'select' };

const values = (option: Select): SessionConfigSelectOption[] =>
  option.options.flatMap((item) => ('group' in item ? item.options : [item]));

/** Whether an option is a select for one category (or one of its usual ids). */
const isOption = (option: SessionConfigOption, category: string, ids: string[]) =>
  option.type === 'select' && (option.category === category || ids.includes(option.id));

/** Whether an option is the session's mode (a select of the `mode` category, or id). */
export const isModeOption = (option: SessionConfigOption): option is Select =>
  isOption(option, 'mode', ['mode']);

/** The select option for one category (or one of its usual ids). */
export function optionFor(options: SessionConfigOption[], category: string, ids: string[]) {
  return options.find((option): option is Select => isOption(option, category, ids));
}

/** The modes the agent offers, and the one it is in. */
function offeredModes(session: OpenSession) {
  const option = optionFor(session.configOptions, 'mode', ['mode']);
  if (option)
    return { ids: values(option).map((v) => v.value), current: option.currentValue, option };
  if (session.modes)
    return {
      ids: session.modes.availableModes.map((mode) => mode.id),
      current: session.modes.currentModeId,
      option: null,
    };
  return null;
}

/**
 * Sets the mode, model and thought level, telling the tracker each result; resolves with the
 * settings and their warnings (the tracker adds the mode).
 */
export async function configure(
  agent: ClientContext,
  spec: AcpSpec,
  session: OpenSession,
  quirk: AcpQuirk,
  step: Step,
  tracker: ModeTracker,
): Promise<AcpConfig> {
  const config: AcpConfig = {
    mode: null,
    modeAsks: false,
    model: null,
    effort: null,
    warnings: [],
  };
  const sessionId = session.id;
  const setOption = async (configId: string, value: string) => {
    try {
      tracker.report(
        await step(
          agent.request(methods.agent.session.setConfigOption, { sessionId, configId, value }),
        ),
      );
      return true;
    } catch (error) {
      if (error instanceof TurnFailure || authRequired(error)) throw error;
      return false;
    }
  };
  const settings = [
    {
      name: 'model' as const,
      want: spec.model,
      option: optionFor(session.configOptions, 'model', ['model']),
    },
    {
      name: 'effort' as const,
      want: spec.effort,
      option: optionFor(session.configOptions, 'thought_level', [
        'effort',
        'thought_level',
        'reasoning_effort',
      ]),
    },
  ];
  for (const { name, want, option } of settings) {
    if (want === null) continue;
    const offered = option && values(option).some((v) => v.value === want);
    if (option && offered && (await setOption(option.id, want))) config[name] = want;
    else config.warnings.push(name);
  }

  const modes = offeredModes(session);
  if (!modes) return config;
  const current = tracker.mode ?? modes.current;
  const choice = chooseMode(modes.ids, current, spec.mode === 'plan', quirk);
  if (!choice) throw new TurnFailure('mode');
  const chosen = choice.id;
  if (modes.option) {
    if (!(await setOption(modes.option.id, chosen))) throw new TurnFailure('mode');
  } else {
    const set = tracker.setting(chosen);
    await step(agent.request(methods.agent.session.setMode, { sessionId, modeId: chosen })).catch(
      (error: unknown) => {
        throw error instanceof TurnFailure || authRequired(error) ? error : new TurnFailure('mode');
      },
    );
    set();
  }
  // Planning, in an asking mode that isn't the plan mode.
  if (
    choice.asks &&
    spec.mode === 'plan' &&
    chosen !== quirk.planMode &&
    foldMode(chosen) !== 'plan'
  )
    config.warnings.push('mode');
  return config;
}

/**
 * The configuration once the mode changed mid-turn (an allowed `switch_mode`, or the agent's
 * `current_mode_update`): `modeAsks` read again, with the `mode` warning when it doesn't ask.
 */
export function followMode(
  config: AcpConfig,
  mode: string,
  planning: boolean,
  quirk: AcpQuirk,
): AcpConfig {
  const { unknownMode: _, ...rest } = config;
  const warnings = config.warnings.filter((warning) => warning !== 'mode');
  return isAsking(mode, planning, quirk)
    ? { ...rest, mode, modeAsks: true, warnings }
    : {
        ...rest,
        mode,
        modeAsks: false,
        warnings: [...warnings, 'mode'],
        unknownMode: shownMode(mode),
      };
}
