import { timingSafeEqual } from 'node:crypto';
import type { supportedChoices } from './supported-choices.ts';
import type { AgentOverrides } from './turn-overrides.ts';

export const sameChoice = (a: AgentOverrides, b?: AgentOverrides): boolean =>
  a.model === b?.model && a.effort === b?.effort;

/** Fixed-size private proof; no Markdown/HTML context is inspected or remembered. */
export function* reportedChoices(
  text: string,
  supported: ReturnType<typeof supportedChoices>,
  launchId: string,
): Generator<AgentOverrides> {
  if (!/^ape-[a-f0-9]{32}$/.test(launchId)) return;
  for (const line of text.split(/\r?\n/)) {
    if (line.length > 200) continue;
    const match =
      /^[ \t]*(?:>[ \t]*)*ape-choice: turn=(ape-[a-f0-9]{32})(?: model=([A-Za-z0-9][A-Za-z0-9._/:-]{0,79}))?(?: effort=([a-z]+))?$/.exec(
        line,
      );
    if (
      !match ||
      match[0] !== line ||
      !timingSafeEqual(Buffer.from(match[1] as string), Buffer.from(launchId))
    )
      continue;
    const [, , model, effort] = match;
    if ((!model && !effort) || (model && !supported.model.values.includes(model))) continue;
    if (effort && !supported.effort.values.includes(effort)) continue;
    yield {
      ...(model ? { model } : {}),
      ...(effort ? { effort: effort as AgentOverrides['effort'] } : {}),
    };
  }
}
