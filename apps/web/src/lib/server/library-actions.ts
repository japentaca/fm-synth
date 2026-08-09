/**
 * Mutaciones de la biblioteca (RF-31) compartidas por las form actions de `/`, `/browse` y
 * `/p/[id]` (RF-34, §4.3): reciben el `FormData` de un envío de formulario normal, sin depender
 * de tipos de SvelteKit, para que cada ruta sólo decida qué hacer con el resultado (`fail`,
 * `redirect`) según su propio contexto — p. ej. `/p/[id]` necesita redirigir tras eliminarse a
 * sí misma, `/` y `/browse` no.
 */

import { createPreset, deletePreset, getDatabase, getPreset, updatePreset, type Preset } from './db';

export type ActionOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; errors: string[] };

/**
 * `Request.formData()` lanza si el cuerpo no es multipart/urlencoded válido — a diferencia de
 * `presets-api.ts`, que envuelve `request.json()` en un `.catch()` para lo mismo, un cuerpo
 * corrupto acá tumbaba la acción entera con un 500 genérico en vez del `fail(400)` con errores
 * que el resto de esta ruta ya usa para cualquier otro dato inválido.
 */
export async function readFormData(request: Request): Promise<FormData | undefined> {
  try {
    return await request.formData();
  } catch {
    return undefined;
  }
}

function requireId(formData: FormData): ActionOutcome<string> {
  const id = formData.get('id');
  if (typeof id !== 'string' || id.length === 0) {
    return { ok: false, status: 400, errors: ['id: se esperaba texto no vacío'] };
  }
  return { ok: true, value: id };
}

export function renamePreset(formData: FormData): ActionOutcome<Preset> {
  const idResult = requireId(formData);
  if (!idResult.ok) return idResult;

  const name = formData.get('name');
  if (typeof name !== 'string' || name.trim().length === 0) {
    return { ok: false, status: 400, errors: ['name: se esperaba texto no vacío'] };
  }

  const db = getDatabase();
  const existing = getPreset(db, idResult.value);
  if (existing === undefined) {
    return { ok: false, status: 404, errors: ['preset no encontrado'] };
  }

  const updated = updatePreset(db, idResult.value, {
    name: name.trim(),
    author: existing.author,
    algorithm: existing.algorithm,
    data: existing.data,
    tags: existing.tags
  }) as Preset;

  return { ok: true, value: updated };
}

export function duplicatePreset(formData: FormData): ActionOutcome<Preset> {
  const idResult = requireId(formData);
  if (!idResult.ok) return idResult;

  const db = getDatabase();
  const existing = getPreset(db, idResult.value);
  if (existing === undefined) {
    return { ok: false, status: 404, errors: ['preset no encontrado'] };
  }

  const copy = createPreset(db, {
    name: `${existing.name} (copia)`,
    author: existing.author,
    algorithm: existing.algorithm,
    data: existing.data,
    tags: existing.tags
  });

  return { ok: true, value: copy };
}

export function deletePresetById(formData: FormData): ActionOutcome<{ id: string }> {
  const idResult = requireId(formData);
  if (!idResult.ok) return idResult;

  const db = getDatabase();
  const deleted = deletePreset(db, idResult.value);
  if (!deleted) {
    return { ok: false, status: 404, errors: ['preset no encontrado'] };
  }

  return { ok: true, value: { id: idResult.value } };
}
