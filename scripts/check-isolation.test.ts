import { describe, expect, it } from 'vitest';
import {
  findForbiddenSpecifiers,
  findImportSpecifiers,
  ISOLATED_PACKAGES,
  repoRootFromHere,
  runIsolationCheck
} from './check-isolation';

describe('detección de imports prohibidos', () => {
  it('reconoce las formas de import que usa el proyecto', () => {
    const source = [
      "import { onMount } from 'svelte';",
      "import type { Handle } from '@sveltejs/kit';",
      "import 'svelte/store';",
      "const mod = await import('vite');",
      "import { createEngine } from '@fm/engine';",
      "import { readFileSync } from 'node:fs';"
    ].join('\n');

    expect(findImportSpecifiers(source)).toEqual([
      'svelte',
      '@sveltejs/kit',
      'svelte/store',
      'vite',
      '@fm/engine',
      'node:fs'
    ]);

    expect(findForbiddenSpecifiers(source)).toEqual([
      'svelte',
      '@sveltejs/kit',
      'svelte/store',
      'vite'
    ]);
  });

  it('no confunde un paquete que apenas empieza igual', () => {
    const source = "import { x } from 'sveltekit-superforms';\nimport { y } from 'vitest';";

    expect(findForbiddenSpecifiers(source)).toEqual([]);
  });
});

describe('estado del workspace', () => {
  it('el motor y el núcleo siguen aislados', () => {
    expect(runIsolationCheck(repoRootFromHere())).toEqual([]);
  });

  it('cubre los dos paquetes que el SPEC exige aislar', () => {
    expect(ISOLATED_PACKAGES).toEqual(['packages/fm-core', 'packages/fm-engine']);
  });
});
