import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { isActionFailure, isHttpError, isRedirect } from '@sveltejs/kit';
import { createDefaultPatch } from '@fm/core';
import { createPreset, getPreset, openDatabase, resetDatabaseForTests } from '../src/lib/server/db';
import type { PresetDetail, PresetSummary } from '../src/lib/server/presets-api';
import { load as loadHomeUntyped, actions as homeActions } from '../src/routes/+page.server';
import { load as loadBrowseUntyped, actions as browseActions } from '../src/routes/browse/+page.server';
import { load as loadDetailUntyped, actions as detailActions } from '../src/routes/p/[id]/+page.server';

// El tipo `PageServerLoad` generado por SvelteKit admite `void` en su parámetro por defecto
// (`.svelte-kit/types/.../$types.d.ts`), así que `load()` llamado fuera del router pierde la
// forma concreta que en verdad devuelve. Se recupera acá con un cast a la forma real, en vez de
// tipar más flojo el `load` de producción sólo para complacer al test.
const loadHome = loadHomeUntyped as (event: unknown) => Promise<{ presets: PresetSummary[] }>;
const loadBrowse = loadBrowseUntyped as (event: unknown) => Promise<{
  presets: PresetSummary[];
  query: string;
  selectedAlgorithm: number | undefined;
  algorithmCount: number;
}>;
const loadDetail = loadDetailUntyped as (
  event: unknown
) => Promise<{ preset: PresetDetail; diagramSvg: string }>;

let dir: string;
let db: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fm-synth-routes-library-'));
  db = openDatabase(join(dir, `${randomUUID()}.db`));
  resetDatabaseForTests(db);
});

afterEach(() => {
  resetDatabaseForTests(undefined);
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function formRequest(fields: Record<string, string>): Request {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return new Request('http://localhost/irrelevant', { method: 'POST', body: data });
}

function malformedFormRequest(): Request {
  return new Request('http://localhost/irrelevant', {
    method: 'POST',
    headers: { 'content-type': 'multipart/form-data; boundary=----x' },
    body: 'not a valid multipart body'
  });
}

describe('GET / (load)', () => {
  it('lista los presets públicos recientes', async () => {
    createPreset(db, { name: 'Uno', algorithm: 1, data: '{}' });

    const result = await loadHome({} as never);
    expect(result.presets).toHaveLength(1);
    expect(result.presets[0].name).toBe('Uno');
    // Sólo el resumen liviano (§4.3): sin `data`, que sólo consume el editor vía la API.
    expect((result.presets[0] as unknown as Record<string, unknown>)['data']).toBeUndefined();
  });
});

describe('/ actions', () => {
  it('rename responde fail(400) con id ausente', async () => {
    const outcome = await homeActions.rename({ request: formRequest({ name: 'X' }) } as never);
    expect(isActionFailure(outcome)).toBe(true);
    if (!isActionFailure(outcome)) return;
    expect(outcome.status).toBe(400);
  });

  it('duplicate crea una copia sin redirigir', async () => {
    const preset = createPreset(db, { name: 'Original', algorithm: 1, data: '{}' });

    const outcome = await homeActions.duplicate({ request: formRequest({ id: preset.id }) } as never);
    expect(outcome).toBeUndefined();

    const all = await loadHome({} as never);
    expect(all.presets).toHaveLength(2);
  });

  it('responde fail(400) en vez de lanzar si el cuerpo del formulario es inválido', async () => {
    const outcome = await homeActions.rename({ request: malformedFormRequest() } as never);
    expect(isActionFailure(outcome)).toBe(true);
    if (!isActionFailure(outcome)) return;
    expect(outcome.status).toBe(400);
  });

  it('delete quita el preset de la portada sin redirigir', async () => {
    const preset = createPreset(db, { name: 'Efímero', algorithm: 1, data: '{}' });

    const outcome = await homeActions.delete({ request: formRequest({ id: preset.id }) } as never);
    expect(outcome).toBeUndefined();
    expect(getPreset(db, preset.id)).toBeUndefined();
  });
});

describe('GET /browse (load)', () => {
  it('filtra por algoritmo vía query string', async () => {
    createPreset(db, { name: 'Alg1', algorithm: 1, data: '{}' });
    createPreset(db, { name: 'Alg7', algorithm: 7, data: '{}' });

    const result = await loadBrowse({
      url: new URL('http://localhost/browse?algorithm=7')
    } as never);
    expect(result.presets).toHaveLength(1);
    expect(result.presets[0].name).toBe('Alg7');
    expect(result.selectedAlgorithm).toBe(7);
  });

  it('busca por texto vía query string', async () => {
    createPreset(db, { name: 'Bell Pluck', algorithm: 1, data: '{}' });
    createPreset(db, { name: 'Rhodes', algorithm: 1, data: '{}' });

    const result = await loadBrowse({ url: new URL('http://localhost/browse?q=Bell') } as never);
    expect(result.presets).toHaveLength(1);
    expect(result.presets[0].name).toBe('Bell Pluck');
  });

  it('ignora un algorithm fuera de rango o no numérico en vez de fallar', async () => {
    createPreset(db, { name: 'Uno', algorithm: 1, data: '{}' });

    const outOfRange = await loadBrowse({
      url: new URL('http://localhost/browse?algorithm=99')
    } as never);
    expect(outOfRange.selectedAlgorithm).toBeUndefined();
    expect(outOfRange.presets).toHaveLength(1);

    const nonNumeric = await loadBrowse({
      url: new URL('http://localhost/browse?algorithm=abc')
    } as never);
    expect(nonNumeric.selectedAlgorithm).toBeUndefined();
  });
});

describe('GET /p/[id] (load)', () => {
  it('devuelve metadata y el SVG de la topología', async () => {
    const preset = createPreset(db, {
      name: 'Rhodes',
      author: 'jntaca',
      algorithm: 5,
      data: JSON.stringify(createDefaultPatch()),
      tags: 'electrico'
    });

    const result = await loadDetail({ params: { id: preset.id } } as never);
    expect(result.preset.name).toBe('Rhodes');
    expect(result.preset.algorithm).toBe(5);
    expect(result.diagramSvg).toContain('<svg');
    expect(result.diagramSvg).toContain('Topología 5');
  });

  it('responde 404 si el preset no existe', async () => {
    let caught: unknown;
    try {
      await loadDetail({ params: { id: randomUUID() } } as never);
    } catch (e) {
      caught = e;
    }
    expect(isHttpError(caught)).toBe(true);
    if (!isHttpError(caught)) return;
    expect(caught.status).toBe(404);
  });
});

describe('/p/[id] actions', () => {
  it('duplicate redirige a la ficha de la copia', async () => {
    const preset = createPreset(db, { name: 'Original', algorithm: 1, data: '{}' });

    let caught: unknown;
    try {
      await detailActions.duplicate({ request: formRequest({ id: preset.id }) } as never);
    } catch (e) {
      caught = e;
    }
    expect(isRedirect(caught)).toBe(true);
    if (!isRedirect(caught)) return;
    expect(caught.status).toBe(303);
    expect(caught.location.startsWith('/p/')).toBe(true);
    expect(caught.location).not.toBe(`/p/${preset.id}`);
  });

  it('delete redirige a /browse porque el propio sujeto de la página desaparece', async () => {
    const preset = createPreset(db, { name: 'Efímero', algorithm: 1, data: '{}' });

    let caught: unknown;
    try {
      await detailActions.delete({ request: formRequest({ id: preset.id }) } as never);
    } catch (e) {
      caught = e;
    }
    expect(isRedirect(caught)).toBe(true);
    if (!isRedirect(caught)) return;
    expect(caught.location).toBe('/browse');
    expect(getPreset(db, preset.id)).toBeUndefined();
  });

  it('rename no redirige: el id de la página sigue existiendo', async () => {
    const preset = createPreset(db, { name: 'Viejo', algorithm: 1, data: '{}' });

    const outcome = await detailActions.rename({
      request: formRequest({ id: preset.id, name: 'Nuevo' })
    } as never);
    expect(outcome).toBeUndefined();
    expect(getPreset(db, preset.id)?.name).toBe('Nuevo');
  });

  it('delete responde fail(404) sin redirigir si el preset ya no existe', async () => {
    const outcome = await detailActions.delete({
      request: formRequest({ id: randomUUID() })
    } as never);
    expect(isActionFailure(outcome)).toBe(true);
    if (!isActionFailure(outcome)) return;
    expect(outcome.status).toBe(404);
  });
});
