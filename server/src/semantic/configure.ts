import type { Config } from '../config.js';
import { createIntentEngine, type IntentEngine } from './engine.js';
import { createProvider } from './providers/index.js';
import type { SemanticContext } from './registry.js';

type IntentConfig = Pick<Config, 'INTENT_PROVIDER' | 'INTENT_FALLBACK' | 'INTENT_TIMEOUT_MS' | 'ANTHROPIC_MODEL' | 'ANTHROPIC_API_KEY'>;
type Logger = Pick<Console, 'warn'>;

/**
 * Chooses the intent provider from config. Offline (mock) is the default; the LLM path
 * needs a backend-held key, and falls back to the mock only when INTENT_FALLBACK=mock.
 */
export function configureIntentEngine(config: IntentConfig, context: SemanticContext, log: Logger = console): IntentEngine {
  if (config.INTENT_PROVIDER === 'mock') return createIntentEngine(createProvider('mock'), context);

  const fallback = config.INTENT_FALLBACK === 'mock' ? createProvider('mock') : undefined;
  if (!config.ANTHROPIC_API_KEY) {
    if (!fallback) throw new Error('INTENT_PROVIDER=anthropic requires ANTHROPIC_API_KEY (or set INTENT_FALLBACK=mock to run offline).');
    log.warn('[intent] ANTHROPIC_API_KEY is not set; using the offline mock provider.');
    return createIntentEngine(fallback, context);
  }

  const llm = createProvider('anthropic', {
    anthropic: { apiKey: config.ANTHROPIC_API_KEY, model: config.ANTHROPIC_MODEL, timeoutMs: config.INTENT_TIMEOUT_MS },
  });
  return createIntentEngine(llm, context, {
    ...(fallback ? { fallback } : {}),
    // The question itself is not logged.
    onFallback: ({ from, to, error }) => log.warn(`[intent] ${from} failed (${error.message}); answered with ${to}.`),
  });
}
