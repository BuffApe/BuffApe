// The look a URL asks for: valid, whole, and with a journey's steps applied. Development only,
// like the home itself.
import { PSEUDO_LOCALES } from '@buffcore/i18n';
import { configuredThemes, type Mode } from '../themes.ts';
import type { PrototypeJourney, PrototypeLook, PrototypePlay } from './home-types.ts';

/** The look a URL asks for (or the product's own): valid, whole, and with a journey's steps. */
export function askedLook<State extends string, Screen extends string, Action>(props: {
  locales: readonly string[];
  journeys: readonly PrototypeJourney<State, Screen, Action>[];
  play?: PrototypePlay;
  look?: Partial<PrototypeLook>;
}): PrototypeLook {
  const journey = props.play ? props.journeys.find((j) => j.key === props.play?.key) : undefined;
  const modes = configuredThemes().product.modes;
  const usable = (mode: string | undefined): Mode => {
    if (mode === 'system') return 'system';
    return mode !== undefined && modes.includes(mode) ? mode : 'light';
  };
  const locales = [...props.locales, ...PSEUDO_LOCALES];
  let look: PrototypeLook = {
    mode: usable(props.look?.mode),
    locale:
      props.look?.locale && locales.includes(props.look.locale)
        ? props.look.locale
        : (props.locales[0] ?? 'en'),
    scale: typeof props.look?.scale === 'number' && props.look.scale > 0 ? props.look.scale : 1,
  };
  if (journey && props.play) {
    for (let i = 0; i <= props.play.step; i++) look = { ...look, ...journey.steps[i]?.look };
  }
  return look;
}
