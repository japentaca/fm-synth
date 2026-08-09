/**
 * Traducción entre la fila de `presets` y el cuerpo JSON de la API — compartida
 * por `/api/presets` y `/api/presets/[id]` para no duplicar el parseo del
 * body ni la forma de la respuesta entre ambas rutas.
 */

import { validatePatch, type Patch } from '@fm/core';
import type { Preset } from './db';

export interface PresetResource {
  id: string;
  name: string;
  author: string | null;
  algorithm: number;
  patch: Patch;
  tags: string | null;
  createdAt: number;
  updatedAt: number;
}

export function toPresetResource(preset: Preset): PresetResource {
  return {
    id: preset.id,
    name: preset.name,
    author: preset.author,
    algorithm: preset.algorithm,
    patch: JSON.parse(preset.data) as Patch,
    tags: preset.tags,
    createdAt: preset.created_at,
    updatedAt: preset.updated_at
  };
}

/** Fila de biblioteca (§4.3 `/`, `/browse`): sin `data`, que sólo necesita el editor vía la API. */
export interface PresetSummary {
  id: string;
  name: string;
  author: string | null;
  algorithm: number;
  tags: string | null;
  updatedAt: number;
}

export function toPresetSummary(preset: Preset): PresetSummary {
  return {
    id: preset.id,
    name: preset.name,
    author: preset.author,
    algorithm: preset.algorithm,
    tags: preset.tags,
    updatedAt: preset.updated_at
  };
}

/** Ficha del preset (§4.3 `/p/[id]`): resumen más `createdAt`, tampoco `data`. */
export interface PresetDetail extends PresetSummary {
  createdAt: number;
}

export function toPresetDetail(preset: Preset): PresetDetail {
  return {
    ...toPresetSummary(preset),
    createdAt: preset.created_at
  };
}

export interface ParsedPresetBody {
  name: string;
  author: string | null;
  tags: string | null;
  patch: Patch;
}

export type ParsePresetBodyResult =
  | { ok: true; value: ParsedPresetBody }
  | { ok: false; errors: string[] };

/**
 * Valida el body de POST/PUT: forma del envoltorio (name/author/tags) más el
 * esquema del patch, con el mismo validador que usa el editor (RF-31, §7.7).
 * Nunca lanza — junta los errores para que la ruta los devuelva todos.
 */
export function parsePresetBody(body: unknown): ParsePresetBodyResult {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, errors: ['cuerpo: se esperaba un objeto JSON'] };
  }

  const record = body as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof record['name'] !== 'string' || record['name'].length === 0) {
    errors.push('name: se esperaba texto no vacío');
  }
  if (
    record['author'] !== undefined &&
    record['author'] !== null &&
    typeof record['author'] !== 'string'
  ) {
    errors.push('author: se esperaba texto o null');
  }
  if (
    record['tags'] !== undefined &&
    record['tags'] !== null &&
    typeof record['tags'] !== 'string'
  ) {
    errors.push('tags: se esperaba texto o null');
  }

  const patchResult = validatePatch(record['patch']);
  if (!patchResult.valid) {
    errors.push(...patchResult.errors.map((e) => `patch.${e}`));
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      name: record['name'] as string,
      author: (record['author'] as string | null | undefined) ?? null,
      tags: (record['tags'] as string | null | undefined) ?? null,
      patch: record['patch'] as Patch
    }
  };
}
