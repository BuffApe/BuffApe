/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { describe, expect, it } from 'vitest';
import { dataWords, hardCodedText } from '../../../packages/cli/src/commands/prototype/checks.ts';
import { builtPanelControls } from '../prototype/studio-agent-controls.ts';
import { studioDrawnScenes } from '../prototype/studio-drawn.ts';

describe('the built turn control scenes carry their samples in props', () => {
  it.each(Object.entries(builtPanelControls))('%s exposes all visible samples', (key, sample) => {
    const scene = studioDrawnScenes.find((scene) => scene.key === key);
    if (!scene) throw new Error(`Missing scene: ${key}`);
    expect(scene.props.builtControls).toEqual(sample);
    const texts = [
      sample.name,
      sample.queuedText ?? '',
      sample.stuck ?? '',
      ...sample.messages.flatMap((m) => [m.text, m.detail ?? '', m.agent ?? '']),
    ];
    expect(hardCodedText(texts, dataWords(scene.props))).toEqual([]);
    const { builtControls: _sample, ...withoutSample } = scene.props;
    if (sample.messages.length || sample.stuck || sample.queuedText) {
      expect(hardCodedText(texts, dataWords(withoutSample))).not.toEqual([]);
    }
  });
});
