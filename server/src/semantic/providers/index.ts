import { createAnthropicProvider, type AnthropicProviderOptions } from './anthropic/anthropic-provider.js';
import { createMockProvider } from './mock/mock-provider.js';
import type { IntentProvider } from './types.js';

export const PROVIDER_NAMES = ['mock', 'anthropic'] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];

/** Every provider returns the same IntentResult JSON shape; the engine validates it. */
export function createProvider(name: ProviderName, options: { anthropic?: AnthropicProviderOptions } = {}): IntentProvider {
  switch (name) {
    case 'mock':
      return createMockProvider();
    case 'anthropic':
      return createAnthropicProvider(options.anthropic);
  }
}

export type { IntentProvider };
