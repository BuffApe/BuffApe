import { studioSample } from '../../studio-sample.ts';
export const states = ['ready', 'stopped', 'missing', 'one-version', 'no-right'] as const;
export type State = (typeof states)[number];
/** The scene's sample records are explicit props, distinct from translated interface copy. */
export function prototypeSample(state: State) {
  return {
    ...studioSample,
    product: { ...studioSample.product, name: 'Notes' },
    proto: {
      ...studioSample.proto,
      versions:
        state === 'one-version' || state === 'no-right'
          ? studioSample.proto.versions.slice(0, 1)
          : [],
    },
  };
}
