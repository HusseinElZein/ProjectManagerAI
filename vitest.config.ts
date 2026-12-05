import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // Tests exercise the shared package from source; the server build uses its compiled output.
      '@pm/core': path.resolve(root, 'packages/core/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/tests/**/*.test.ts', 'apps/server/tests/**/*.test.ts', 'apps/web/tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
  },
});
