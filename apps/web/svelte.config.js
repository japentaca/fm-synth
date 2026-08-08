import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
export default {
  preprocess: vitePreprocess(),
  kit: {
    // Proceso persistente con acceso al sistema de archivos: la biblioteca
    // guarda en SQLite y los entornos sin estado no sirven (RT-6).
    adapter: adapter()
  }
};
