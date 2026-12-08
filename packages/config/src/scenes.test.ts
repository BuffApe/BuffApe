import { describe, expect, it } from 'vitest';
import { defineScenes, FRAME_SIZES, frameSizes, ScenesError, sceneUrl } from './scenes.ts';

describe('frameSizes', () => {
  it('shows desktop scenes at 1440 by 900 unless the product sets its own frame', () => {
    expect(frameSizes()).toBe(FRAME_SIZES);
    expect(FRAME_SIZES.desktop).toEqual({ width: 1440, height: 900 });
    const own = frameSizes({ prototype: { frame: { width: 1280, height: 800 } } });
    expect(own.desktop).toEqual({ width: 1280, height: 800 });
    expect(own.phone).toBe(FRAME_SIZES.phone);
    expect(FRAME_SIZES.desktop.width).toBe(1440);
  });
});

describe('sceneUrl', () => {
  const look = { theme: 'soft', mode: 'dark', locale: 'es' };

  it('asks for the scene in a theme, mode and language', () => {
    expect(sceneUrl('http://app.test', 'notes', look)).toBe(
      'http://app.test/_scene?key=notes&theme=soft&mode=dark&locale=es',
    );
  });

  it('carries a scale only when one is given', () => {
    expect(sceneUrl('', 'notes', { ...look, scale: 1.3 })).toBe(
      '/_scene?key=notes&theme=soft&mode=dark&locale=es&scale=1.3',
    );
    expect(sceneUrl('', 'notes', { ...look, scale: undefined })).not.toContain('scale');
  });

  it('carries a look in the fragment, which never reaches the server', () => {
    const preview = JSON.stringify({ base: 'warm', change: { key: 'paper' } });
    const url = new URL(sceneUrl('http://app.test', '', { ...look, preview }));
    expect(url.search).toBe('?key=&theme=soft&mode=dark&locale=es');
    expect(new URLSearchParams(url.hash.slice(1)).get('look')).toBe(preview);
    expect(sceneUrl('', 'notes', look)).not.toContain('#');
  });
});

const app = {
  Greeting: (props: { name: string; onWave: () => void }) => props.name,
  Empty: () => null,
};
const admin = { People: (props: { people: readonly string[] }) => props.people.length };
type Views = { app: typeof app; admin: typeof admin };

describe('defineScenes', () => {
  it('fills in each surface’s frame and keeps the flows', () => {
    const result = defineScenes<Views>({
      scenes: [
        {
          key: 'hello',
          title: 'Greeting',
          surface: 'app',
          view: 'Greeting',
          props: { name: 'Ana', onWave: () => {} },
        },
        {
          key: 'tablet',
          title: 'Tablet',
          surface: 'app',
          frame: 'tablet',
          view: 'Empty',
          props: {},
        },
        { key: 'people', title: 'People', surface: 'admin', view: 'People', props: { people: [] } },
      ],
      flows: [{ key: 'first', title: 'First', steps: [{ scene: 'hello', caption: 'Hi' }] }],
    });
    expect(result.scenes.map((s) => s.frame)).toEqual(['phone', 'tablet', 'admin']);
    expect(result.flows).toHaveLength(1);
  });

  it('keeps a scene’s layout exceptions and refuses one without a reason', () => {
    const allowed = {
      kind: 'overlap',
      element: 'Badge',
      reason: 'The badge sits on the avatar.',
    } as const;
    const scene = { key: 'e', title: 'E', surface: 'app', view: 'Empty', props: {} } as const;
    const kept = defineScenes<Views>({ scenes: [{ ...scene, layoutExceptions: [allowed] }] });
    expect(kept.scenes[0]?.layoutExceptions).toEqual([allowed]);
    expect(() =>
      defineScenes<Views>({
        scenes: [{ ...scene, layoutExceptions: [{ kind: 'gap', reason: ' ' }] }],
      }),
    ).toThrow(/sets aside a layout hint without a reason/);
  });

  it('checks each scene’s props against its view', () => {
    defineScenes<Views>({
      scenes: [
        // @ts-expect-error: Greeting needs `onWave`
        { key: 'a', title: 'A', surface: 'app', view: 'Greeting', props: { name: 'Ana' } },
        // @ts-expect-error: People is an admin view
        { key: 'b', title: 'B', surface: 'app', view: 'People', props: { people: [] } },
        // @ts-expect-error: no such view
        { key: 'c', title: 'C', surface: 'admin', view: 'Nope', props: {} },
      ],
    });
  });

  it('names every duplicate key and every step that shows no scene', () => {
    const scene = { title: 'T', surface: 'app', view: 'Empty', props: {} } as const;
    const define = () =>
      defineScenes<Views>({
        scenes: [
          { key: 'a', ...scene },
          { key: 'a', ...scene },
        ],
        flows: [
          { key: 'f', title: 'F', steps: [{ scene: 'a', caption: '' }] },
          { key: 'f', title: 'F', steps: [{ scene: 'missing', caption: '' }] },
          { key: 'g', title: 'G', steps: [] },
        ],
      });
    expect(define).toThrow(ScenesError);
    expect(define).toThrow(
      /two scenes are called "a"[\s\S]*two flows are called "f"[\s\S]*"missing", no scene[\s\S]*"g" has no steps/,
    );
  });
});
