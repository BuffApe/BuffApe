// /prototype?embed&mode&locale&scale: the product's prototype as one app, with its states and
// journeys panel outside it. Development only: `app/prototype.tsx` loads this file behind __DEV__,
// so production builds leave it, the store and the sample data out.
import type { PrototypeLook } from '@buffcore/app-shell/prototype';
import { useLocalSearchParams } from 'expo-router';
import { PrototypeApp } from '../../../../prototype/home.tsx';

type Query = { embed?: string; mode?: string; locale?: string; scale?: string };

/** The look a URL asks for; the home keeps it to what the product offers. */
function lookOf({ mode, locale, scale }: Omit<Query, 'embed'>): Partial<PrototypeLook> {
  const size = Number(scale);
  return {
    ...(mode ? { mode } : {}),
    ...(locale ? { locale } : {}),
    ...(scale && Number.isFinite(size) && size > 0 ? { scale: size } : {}),
  };
}

export function HomeRoute() {
  const { embed, ...look } = useLocalSearchParams<Query>();
  return <PrototypeApp embedded={embed === '1' || embed === 'true'} look={lookOf(look)} />;
}
