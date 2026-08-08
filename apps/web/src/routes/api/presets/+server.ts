import { json } from '@sveltejs/kit';
import { createPreset, getDatabase, listPresets } from '$lib/server/db';
import { parsePresetBody, toPresetResource } from '$lib/server/presets-api';
import type { RequestHandler } from './$types';

const ALGORITHM_PARAM_PATTERN = /^\d+$/;

export const GET: RequestHandler = ({ url }) => {
  const algorithmParam = url.searchParams.get('algorithm');
  let algorithm: number | undefined;

  if (algorithmParam !== null) {
    if (!ALGORITHM_PARAM_PATTERN.test(algorithmParam)) {
      return json({ errors: ['algorithm: se esperaba un entero'] }, { status: 400 });
    }
    algorithm = Number(algorithmParam);
  }

  const presets = listPresets(getDatabase(), algorithm).map(toPresetResource);
  return json(presets);
};

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => undefined);
  const parsed = parsePresetBody(body);
  if (!parsed.ok) {
    return json({ errors: parsed.errors }, { status: 400 });
  }

  const preset = createPreset(getDatabase(), {
    name: parsed.value.name,
    author: parsed.value.author,
    algorithm: parsed.value.patch.algorithm,
    data: JSON.stringify(parsed.value.patch),
    tags: parsed.value.tags
  });

  return json(toPresetResource(preset), { status: 201 });
};
