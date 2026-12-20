import type { ModelConfig } from './types.js';

// Resolve legacy short labels only for verified versions. Never publish arbitrary upstream identifiers.
export function modelDisplayName(model: Pick<ModelConfig, 'name' | 'kind' | 'model'>) {
  if (model.kind === 'chat') {
    if (model.name === 'Claude' && model.model === 'claude-opus-4-8') return 'Claude Opus 4.8';
    if (model.name === 'gpt6.1' && model.model === 'gpt-6.1-sol') return 'GPT-6.1 Sol';
  }
  return model.name;
}
