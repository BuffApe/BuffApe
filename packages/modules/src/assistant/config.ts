import type { AiConfig } from '../ai/index.ts';
import { featureConfig } from '../shared/feature-config.ts';

export interface AssistantConfig {
  /** A personal AI class: questions and reads about people require audited AI call access. */
  class: string;
}
const config = featureConfig<AssistantConfig>('assistant');
export const assistantConfig = config.get;
export const setAssistantConfig = config.set;

export function checkAssistantClass(settings: AssistantConfig, ai: AiConfig): void {
  if (ai.classes[settings.class]?.personal !== true) {
    throw new Error(
      `The assistant class "${settings.class}" must declare personal: true so opening its AI calls is audited`,
    );
  }
}
