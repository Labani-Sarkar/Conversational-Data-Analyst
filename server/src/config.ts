import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { DEFAULT_ANTHROPIC_MODEL } from './semantic/providers/anthropic/anthropic-provider.js';
import { PROVIDER_NAMES } from './semantic/providers/index.js';

// Load the repo-root .env if present (works from both src/ and dist/). Real env vars win.
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Interface to bind. Loopback by default: the API is reached through the Next.js server, not the network. */
  HOST: z.string().min(1).default('127.0.0.1'),
  /** Shared secret the Next.js server sends as a Bearer token. Required in production. */
  API_AUTH_TOKEN: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().min(32).optional()),
  /** Per-client requests per minute on query routes (0 disables). */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).max(10_000).default(30),
  DATABASE_PATH: z.string().min(1).default('./data/analyst.db'),
  SEED_ON_START: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  INTENT_PROVIDER: z.enum(PROVIDER_NAMES).default('mock'),
  /** What to do when the LLM provider fails or is unconfigured: answer with the mock parser, or fail. */
  INTENT_FALLBACK: z.enum(['mock', 'none']).default('mock'),
  INTENT_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(8000),
  ANTHROPIC_MODEL: z.string().min(1).default(DEFAULT_ANTHROPIC_MODEL),
  /** Backend-only secret. Never prefix with NEXT_PUBLIC_. */
  // An empty `ANTHROPIC_API_KEY=` line means unset (offline), not a configuration error.
  ANTHROPIC_API_KEY: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().min(1).optional()),
  ANALYTICS_MAX_ROWS: z.coerce.number().int().min(1).max(5000).default(500),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV === 'production' && !env.API_AUTH_TOKEN) {
    ctx.addIssue({ code: 'custom', path: ['API_AUTH_TOKEN'], message: 'API_AUTH_TOKEN (32+ characters) is required in production' });
  }
});

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
