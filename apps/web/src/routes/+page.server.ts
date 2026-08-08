import { createDefaultPatch } from '@fm/core';
import type { PageServerLoad } from './$types';

/**
 * Carga en el servidor: la portada de la biblioteca se renderiza sin
 * JavaScript en el cliente (RF-34). Por ahora sólo demuestra que la app
 * consume el patch de fm-core, la única definición que existe.
 */
export const load: PageServerLoad = () => {
  const patch = createDefaultPatch();

  return {
    patchName: patch.name,
    algorithm: patch.algorithm,
    operatorCount: patch.operators.length
  };
};
