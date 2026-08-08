// El worklet (fm-processor.ts) se compila con este script separado, no como
// parte del build normal de SvelteKit — `audioWorklet.addModule()` necesita
// una URL propia, servida con Content-Type de JavaScript. Dejar que Vite lo
// bundlee implícitamente vía `new URL(..., import.meta.url)` lo empuja por
// su pipeline de assets genérico, que adivina el MIME por la extensión del
// archivo FUENTE (`.ts`) — y `.ts` colisiona con el tipo MIME de video
// "MPEG transport stream", así que el navegador rechaza el módulo tanto si
// Vite lo incrusta como `data:` URL como si lo emite como archivo aparte
// (conserva la extensión). Compilarlo aparte a un `.js` real en `static/`
// evita la colisión de raíz: static/ se sirve tal cual, con el MIME que le
// corresponde a `.js`.
//
// `bessel-test-processor.ts` se compila por el mismo motivo, como una
// segunda entrada aparte: es el worklet de sólo prueba de la verificación de
// Bessel dentro del worklet (§7.1) y necesita su propia URL de módulo, igual
// que el de producción.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const resolve = (relative) => fileURLToPath(new URL(relative, import.meta.url));

const alias = {
  '@fm/core': resolve('../../../packages/fm-core/src/index.ts'),
  '@fm/engine': resolve('../../../packages/fm-engine/src/index.ts')
};

async function buildWorkletEntry(entry, fileName) {
  await build({
    root: resolve('..'),
    configFile: false,
    logLevel: 'warn',
    resolve: { alias },
    build: {
      outDir: 'static',
      emptyOutDir: false,
      minify: false,
      sourcemap: false,
      lib: {
        entry: resolve(entry),
        formats: ['es'],
        fileName: () => fileName
      }
    }
  });
}

await buildWorkletEntry('../src/lib/audio/fm-processor.ts', 'fm-processor.js');
await buildWorkletEntry('../src/lib/audio/bessel-test-processor.ts', 'fm-bessel-test-processor.js');
