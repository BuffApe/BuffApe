/**
 * The one mode tracker: the session's mode as every source reports it, in the order they arrive,
 * and whether it is known to ask (`modeAsks`). The sources: the `session/new`, `load` or `resume`
 * result's modes and config options; `current_mode_update`; `config_option_update` (the mode
 * option, which `configure` prefers); `set_config_option`'s result (its options); `set_mode`'s
 * result (the mode set, unless another source reported while it was asked: then that report
 * stands); and an allowed `switch_mode`. A report naming several modes counts the first not known
 * to ask, so one asking mode never hides another. Until a source reports a mode it is null and `modeAsks`
 * is false, the safe side. The turn's first config line is written by `start`; after it, each
 * change writes the line again, with the `mode` warning whenever it may not ask.
 * Plain Node only.
 *
 * Limits: the tracker sees only what the agent reports, not which of its sources is in force.
 * - A permissive mode one source reported is forgotten once another reports: only the last counts.
 */
import type { SessionConfigOption, SessionModeState } from '@agentclientprotocol/sdk';
import { followMode, isModeOption } from './config.ts';
import type { AcpConfig } from './lines.ts';
import { isAsking } from './modes.ts';
import type { AcpQuirk } from './quirks.ts';

/** What one source says: a mode, or modes, or config options (whose mode option counts). */
export interface ModeReport {
  currentModeId?: string | null;
  modes?: SessionModeState | null;
  configOptions?: readonly SessionConfigOption[] | null;
}

export interface ModeTracker {
  report(source: ModeReport): void;
  /** `set_mode` is about to be asked for; the function it gives is called once it succeeds. */
  setting(mode: string): () => void;
  /** The mode reported last; null until one is. */
  readonly mode: string | null;
  /** The first config line, from `configure`'s settings and the mode so far; later ones follow. */
  start(settings: AcpConfig): AcpConfig;
}

/**
 * The mode one report names, or null when it names none. A report may carry several (a mode,
 * several mode options, a legacy `currentModeId`): then the first not known to ask, if any, so
 * `modeAsks` is false whenever any of them may act without asking.
 */
function reported(source: ModeReport, asks: (mode: string) => boolean): string | null {
  const options = (source.configOptions ?? []).filter((option) => isModeOption(option));
  const named = [
    source.currentModeId,
    ...options.map((option) => option.currentValue),
    source.modes?.currentModeId,
  ].filter((mode): mode is string => typeof mode === 'string');
  return named.find((mode) => !asks(mode)) ?? named[0] ?? null;
}

export function createModeTracker(
  planning: boolean,
  quirk: AcpQuirk,
  write: (config: AcpConfig) => void,
): ModeTracker {
  let mode: string | null = null;
  let reports = 0;
  let inEffect: AcpConfig | null = null;
  const apply = (next: string) => {
    mode = next;
    if (!inEffect || inEffect.mode === next) return;
    const config = followMode(inEffect, next, planning, quirk);
    inEffect = config;
    write(config);
  };
  return {
    report(source) {
      const next = reported(source, (id) => isAsking(id, planning, quirk));
      if (next === null) return;
      reports += 1;
      apply(next);
    },
    setting(asked) {
      const before = reports;
      return () => {
        if (reports === before) apply(asked);
      };
    },
    get mode() {
      return mode;
    },
    start(settings) {
      const { unknownMode: _, ...base } = settings;
      if (mode === null) inEffect = { ...base, mode: null, modeAsks: false };
      else {
        const followed = followMode(base, mode, planning, quirk);
        // The first line keeps `configure`'s own warnings (a plan mode it couldn't set).
        const warnings = [...new Set([...base.warnings, ...followed.warnings])];
        inEffect = { ...followed, warnings };
      }
      return inEffect;
    },
  };
}
