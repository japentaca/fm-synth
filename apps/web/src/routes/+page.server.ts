import { fail } from '@sveltejs/kit';
import { getDatabase, listRecentPublicPresets } from '$lib/server/db';
import { deletePresetById, duplicatePreset, readFormData, renamePreset } from '$lib/server/library-actions';
import { toPresetSummary } from '$lib/server/presets-api';
import type { Actions, PageServerLoad } from './$types';

const RECENT_PRESETS_LIMIT = 20;

/** Portada de la biblioteca (§4.3 `/`): presets públicos recientes, sin JavaScript (RF-32/34). */
export const load: PageServerLoad = () => {
  const presets = listRecentPublicPresets(getDatabase(), RECENT_PRESETS_LIMIT).map(toPresetSummary);
  return { presets };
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
