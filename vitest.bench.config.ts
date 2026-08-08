import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const resolveFromRoot = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/**
 * Config separada para regenerar la línea base de rendimiento (RNF-5).
 * Deliberadamente fuera de `vitest.config.ts`: su `include` sólo alcanza
 * `packages/fm-engine/perf/*.bench.ts`, así que `npm run test`/`check` nunca
 * la corre ni reescribe `baseline.json` de paso.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@fm/core': resolveFromRoot('./packages/fm-core/src/index.ts'),
      '@fm/engine': resolveFromRoot('./packages/fm-engine/src/index.ts')
    }
  },
  test: {
    environment: 'node',
    include: ['packages/fm-engine/perf/*.bench.ts']
  }
});
