import { expect, it } from 'vitest';
import { assistantScenes } from '../../../prototype/assistant.ts';

it('includes failed and asking before any reads as prototype scenes', () => {
  expect(assistantScenes.find((scene) => scene.key === 'assistant-failed')?.props).toMatchObject({
    stage: 'failed',
    reads: [],
  });
  expect(
    assistantScenes.find((scene) => scene.key === 'assistant-asking-pending')?.props,
  ).toMatchObject({ stage: 'asking', reads: [] });
});
