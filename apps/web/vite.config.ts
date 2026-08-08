import { sveltekit } from '@sveltejs/kit/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const packageSource = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  plugins: [sveltekit()],
  resolve: {
    // La app consume la fuente de los paquetes, no un build intermedio. La
    // dirección de la dependencia es de un solo sentido: la web importa el
    // motor, el motor no sabe que la web existe (RNF-6).
    alias: {
      '@fm/core': packageSource('../../packages/fm-core/src/index.ts'),
      '@fm/engine': packageSource('../../packages/fm-engine/src/index.ts')
    }
  }
});
