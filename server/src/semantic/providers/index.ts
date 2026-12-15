import { createMockProvider } from './mock/mock-provider.js';
import type { IntentProvider } from './types.js';

export const PROVIDER_NAMES = ['mock'] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];

/** Add LLM-backed providers here; they must return the same IntentResult JSON shape. */
export function createProvider(name: ProviderName): IntentProvider {
  switch (name) {
    case 'mock':
      return createMockProvider();
  }
}

export type { IntentProvider };
