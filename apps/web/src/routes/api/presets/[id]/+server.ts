import { json } from '@sveltejs/kit';
import { deletePreset, getDatabase, getPreset, updatePreset } from '$lib/server/db';
import { parsePresetBody, toPresetResource } from '$lib/server/presets-api';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
  const preset = getPreset(getDatabase(), params.id);
  if (preset === undefined) {
    return json({ errors: ['preset no encontrado'] }, { status: 404 });
  }
  return json(toPresetResource(preset));
};

export const PUT: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => undefined);
  const parsed = parsePresetBody(body);
  if (!parsed.ok) {
    return json({ errors: parsed.errors }, { status: 400 });
  }

  const updated = updatePreset(getDatabase(), params.id, {
    name: parsed.value.name,
    author: parsed.value.author,
    algorithm: parsed.value.patch.algorithm,
    data: JSON.stringify(parsed.value.patch),
    tags: parsed.value.tags
  });

  if (updated === undefined) {
    return json({ errors: ['preset no encontrado'] }, { status: 404 });
  }

  return json(toPresetResource(updated));
};

export const DELETE: RequestHandler = ({ params }) => {
  const deleted = deletePreset(getDatabase(), params.id);
  if (!deleted) {
    return json({ errors: ['preset no encontrado'] }, { status: 404 });
  }
  return new Response(null, { status: 204 });
};
