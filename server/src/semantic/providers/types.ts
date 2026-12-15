import type { SemanticContext } from '../registry.js';

/**
 * A provider turns a question into a candidate IntentResult. Its output is untrusted:
 * the engine validates it with Zod and against the semantic registry. Implementations
 * may be a deterministic parser (mock) or an LLM constrained to the same JSON schema.
 */
export interface IntentProvider {
  readonly name: string;
  parse(question: string, context: SemanticContext): Promise<unknown>;
}
