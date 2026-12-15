import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';
import { DIMENSION_IDS, FILTER_FIELDS, METRIC_IDS } from '@cda/shared';
import type { SemanticContext } from '../../registry.js';
import type { IntentProvider } from '../types.js';
import { buildSystemPrompt } from './vocabulary.js';

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

/**
 * Wire schema for structured outputs: every field required, enums from the registry,
 * no free-form field that could carry SQL. The engine still re-validates the result
 * with the shared IntentResultSchema and the semantic registry.
 */
const WireFilter = z.object({ field: z.enum(FILTER_FIELDS), values: z.array(z.string()), exclude: z.boolean() });
export const WireIntentSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('query'),
    intent: z.object({
      metric: z.enum(METRIC_IDS),
      groupBy: z.array(z.enum(DIMENSION_IDS)),
      filters: z.array(WireFilter),
      timeRange: z.object({ from: z.string(), to: z.string() }).nullable(),
      sort: z.object({ by: z.enum(['metric', ...DIMENSION_IDS]), direction: z.enum(['asc', 'desc']) }).nullable(),
      limit: z.number().int().nullable(),
    }),
    assumptions: z.array(z.string()),
  }),
  z.object({ kind: z.literal('clarification'), question: z.string(), options: z.array(z.string()) }),
  z.object({ kind: z.literal('unsupported'), reason: z.string(), suggestions: z.array(z.string()) }),
]);

/** The slice of the SDK this provider uses; injectable so tests never hit the network. */
export type MessagesParser = Pick<Anthropic['beta']['messages'], 'parse'>;

export interface AnthropicProviderOptions {
  model?: string;
  /** Hard deadline for the whole call, retries included. */
  timeoutMs?: number;
  apiKey?: string;
  messages?: MessagesParser;
}

export class LlmIntentError extends Error {}

export function createAnthropicProvider({ model = DEFAULT_ANTHROPIC_MODEL, timeoutMs = 8000, apiKey, messages }: AnthropicProviderOptions = {}): IntentProvider {
  const api = messages ?? new Anthropic({ ...(apiKey ? { apiKey } : {}), maxRetries: 1, timeout: timeoutMs }).beta.messages;
  let cachedPrompt: { ctx: SemanticContext; text: string } | undefined;

  return {
    name: 'anthropic',
    async parse(question, ctx) {
      if (cachedPrompt?.ctx !== ctx) cachedPrompt = { ctx, text: buildSystemPrompt(ctx) };
      const response = await api.parse(
        {
          model,
          max_tokens: 8000,
          output_config: { effort: 'low', format: betaZodOutputFormat(WireIntentSchema) },
          // Static vocabulary first so repeated questions can reuse the cached prefix.
          system: [{ type: 'text', text: cachedPrompt.text, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: question }],
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        },
        { signal: AbortSignal.timeout(timeoutMs) },
      );
      if (response.stop_reason === 'refusal') throw new LlmIntentError('Model declined the request');
      if (response.stop_reason === 'max_tokens') throw new LlmIntentError('Model output was truncated');
      if (!response.parsed_output) throw new LlmIntentError('Model returned no structured output');
      return response.parsed_output;
    },
  };
}
