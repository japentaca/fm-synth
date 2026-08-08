import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const resolveFromRoot = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  resolve: {
    // Los paquetes del workspace se resuelven a su fuente, no a un build: el
    // motor se verifica tal cual se escribe.
    alias: {
      '@fm/core': resolveFromRoot('./packages/fm-core/src/index.ts'),
      '@fm/engine': resolveFromRoot('./packages/fm-engine/src/index.ts'),
      $lib: resolveFromRoot('./apps/web/src/lib')
    }
  },
  test: {
    environment: 'node',
    include: ['packages/*/test/**/*.test.ts', 'scripts/**/*.test.ts', 'apps/*/test/**/*.test.ts']
  }
});
