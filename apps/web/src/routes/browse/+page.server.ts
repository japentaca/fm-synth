import { ALGORITHMS } from '@fm/core';
import { fail } from '@sveltejs/kit';
import { getDatabase, searchPresets } from '$lib/server/db';
import { deletePresetById, duplicatePreset, readFormData, renamePreset } from '$lib/server/library-actions';
import { toPresetSummary } from '$lib/server/presets-api';
import type { Actions, PageServerLoad } from './$types';

const ALGORITHM_PARAM_PATTERN = /^\d+$/;

/**
 * Filtro por topología y búsqueda de texto vía query string (RF-32), no estado de cliente: así
 * el filtro sobrevive a la recarga completa de página que hace un formulario GET sin JavaScript
 * (RF-34). Un `algorithm` fuera de rango o no numérico se ignora en vez de rechazar la página —
 * a diferencia de `/api/presets`, esto es HTML para personas, no un contrato de API.
 */
export const load: PageServerLoad = ({ url }) => {
  const algorithmParam = url.searchParams.get('algorithm');
  let algorithm: number | undefined;
  if (algorithmParam !== null && ALGORITHM_PARAM_PATTERN.test(algorithmParam)) {
    const parsed = Number(algorithmParam);
    if (parsed >= 1 && parsed <= ALGORITHMS.length) {
      algorithm = parsed;
    }
  }

  const query = url.searchParams.get('q') ?? '';
  const presets = searchPresets(getDatabase(), { text: query, algorithm }).map(toPresetSummary);

  return {
    presets,
    query,
    selectedAlgorithm: algorithm,
    algorithmCount: ALGORITHMS.length
  };
};

/** RF-31/34: renombrar, duplicar y eliminar por envío de formulario normal. */
export const actions: Actions = {
  rename: async ({ request }) => {
    const formData = await readFormData(request);
    if (formData === undefined) return fail(400, { errors: ['cuerpo: formulario inválido'] });
    const result = renamePreset(formData);
    if (!result.ok) return fail(result.status, { errors: result.errors });
  },
  duplicate: async ({ request }) => {
    const formData = await readFormData(request);
    if (formData === undefined) return fail(400, { errors: ['cuerpo: formulario inválido'] });
    const result = duplicatePreset(formData);
    if (!result.ok) return fail(result.status, { errors: result.errors });
  },
  delete: async ({ request }) => {
    const formData = await readFormData(request);
    if (formData === undefined) return fail(400, { errors: ['cuerpo: formulario inválido'] });
    const result = deletePresetById(formData);
    if (!result.ok) return fail(result.status, { errors: result.errors });
  }
};
