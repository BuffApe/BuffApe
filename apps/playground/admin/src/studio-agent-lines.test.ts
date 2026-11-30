import { describe, expect, it } from 'vitest';
import {
  dataWords,
  hardCodedText,
} from '../../../../packages/cli/src/commands/prototype/checks.ts';
import { builtPanelLines } from '../../prototype/studio-agent-lines.ts';
import { studioDrawnScenes } from '../../prototype/studio-drawn.ts';

describe('the built panel scenes carry their visible sample words', () => {
  it.each(['tools', 'refused', 'permission'] as const)(
    '%s exposes its data to the en-XA check',
    (look) => {
      const scene = studioDrawnScenes.find(({ key }) => key === `studio-agent-${look}`);
      if (!scene) throw new Error(`Missing scene: ${look}`);
      const texts = builtPanelLines[look].flatMap((line) => [
        line.text,
        ...(line.tool?.targets ?? []),
        line.permission?.path ?? '',
        line.agent ?? '',
      ]);
      expect(scene.props.builtPanel).toEqual(builtPanelLines[look]);
      expect(hardCodedText(texts, dataWords(scene.props))).toEqual([]);
      const { builtPanel: _lines, ...withoutLines } = scene.props;
      expect(hardCodedText(texts, dataWords(withoutLines))).not.toEqual([]);
    },
  );
});
