// /prototype's query: the look the viewer or the workbench asks for, whether the panel is hidden
// (`embed=1`), and a named state to open on (`state=many`, for a review at a width). The home
// itself is in the product's `prototype/home.tsx`.
import { useLocalSearchParams } from 'expo-router';
import { PlaygroundHome } from '../../../prototype/home.tsx';
import { NOTES_STATES, type NotesState } from '../../../prototype/seeds.ts';

type Query = { embed?: string; mode?: string; locale?: string; scale?: string; state?: string };

export function PrototypeHomeRoute() {
  const { embed, mode, locale, scale, state } = useLocalSearchParams<Query>();
  const asked = Number(scale);
  const start = NOTES_STATES.includes(state as NotesState) ? (state as NotesState) : undefined;
  return (
    <PlaygroundHome
      embedded={embed === '1'}
      look={{
        ...(mode ? { mode } : {}),
        ...(locale ? { locale } : {}),
        ...(asked > 0 ? { scale: asked } : {}),
      }}
      {...(start === undefined ? {} : { start })}
    />
  );
}
