import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NextConfig } from 'next';

// Share the repo-root .env with the server workspace (server-side only: nothing here is NEXT_PUBLIC_). Real env vars win.
// /api/* is forwarded by app/api/[...path]/route.ts, which attaches the API service token.
const rootEnv = resolve(process.cwd(), '../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
};

export default nextConfig;
