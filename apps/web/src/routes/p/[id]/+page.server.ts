import { computeAlgorithmScene, renderAlgorithmSceneToSvg } from '@fm/core';
import { error, fail, redirect } from '@sveltejs/kit';
import { getDatabase, getPreset } from '$lib/server/db';
import { deletePresetById, duplicatePreset, readFormData, renamePreset } from '$lib/server/library-actions';
import { toPresetDetail } from '$lib/server/presets-api';
import type { Actions, PageServerLoad } from './$types';

/** Ficha del preset (§4.3 `/p/[id]`, RF-33): metadata más el diagrama de su topología en SVG. */
export const load: PageServerLoad = ({ params }) => {
  const preset = getPreset(getDatabase(), params.id);
  if (preset === undefined) {
    error(404, 'Preset no encontrado');
  }

  const diagramSvg = renderAlgorithmSceneToSvg(computeAlgorithmScene(preset.algorithm));

  return {
    preset: toPresetDetail(preset),
    diagramSvg
  };
};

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
    redirect(303, `/p/${result.value.id}`);
  },
  // A diferencia de `/` y `/browse`, eliminar acá borra el propio sujeto de la página: sin
  // redirigir, el `load` de la recarga posterior a la acción encontraría un id inexistente.
  delete: async ({ request }) => {
    const formData = await readFormData(request);
    if (formData === undefined) return fail(400, { errors: ['cuerpo: formulario inválido'] });
    const result = deletePresetById(formData);
    if (!result.ok) return fail(result.status, { errors: result.errors });
    redirect(303, '/browse');
  }
};
