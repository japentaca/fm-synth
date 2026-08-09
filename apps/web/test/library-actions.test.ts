import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { createPreset, getPreset, openDatabase, resetDatabaseForTests } from '../src/lib/server/db';
import {
  deletePresetById,
  duplicatePreset,
  readFormData,
  renamePreset
} from '../src/lib/server/library-actions';

let dir: string;
let db: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fm-synth-library-actions-'));
  db = openDatabase(join(dir, `${randomUUID()}.db`));
  resetDatabaseForTests(db);
});

afterEach(() => {
  resetDatabaseForTests(undefined);
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe('readFormData', () => {
  it('devuelve undefined en vez de lanzar si el cuerpo no es multipart/urlencoded válido', async () => {
    const request = new Request('http://localhost/irrelevant', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=----x' },
      body: 'not a valid multipart body'
    });

    await expect(readFormData(request)).resolves.toBeUndefined();
  });

  it('devuelve el FormData para un cuerpo válido', async () => {
    const data = new FormData();
    data.set('id', 'x');
    const request = new Request('http://localhost/irrelevant', { method: 'POST', body: data });

    const result = await readFormData(request);
    expect(result?.get('id')).toBe('x');
  });
});

describe('renamePreset', () => {
  it('renombra preservando el resto de los campos', () => {
    const preset = createPreset(db, { name: 'Viejo', algorithm: 3, data: '{}', tags: 'x' });

    const result = renamePreset(formData({ id: preset.id, name: '  Nuevo  ' }));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.name).toBe('Nuevo');
    expect(result.value.algorithm).toBe(3);
    expect(result.value.tags).toBe('x');
  });

  it('rechaza un name vacío o en blanco', () => {
    const preset = createPreset(db, { name: 'Viejo', algorithm: 1, data: '{}' });

    const result = renamePreset(formData({ id: preset.id, name: '   ' }));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(400);
  });

  it('rechaza un id ausente', () => {
    const result = renamePreset(formData({ name: 'Nuevo' }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(400);
  });

  it('devuelve 404 si el preset no existe', () => {
    const result = renamePreset(formData({ id: randomUUID(), name: 'Nuevo' }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(404);
  });
});

describe('duplicatePreset', () => {
  it('crea una copia con nuevo id, preservando los datos del original', () => {
    const preset = createPreset(db, {
      name: 'Original',
      author: 'jntaca',
      algorithm: 5,
      data: '{"x":1}',
      tags: 'brillante'
    });

    const result = duplicatePreset(formData({ id: preset.id }));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).not.toBe(preset.id);
    expect(result.value.name).toBe('Original (copia)');
    expect(result.value.author).toBe('jntaca');
    expect(result.value.algorithm).toBe(5);
    expect(result.value.data).toBe('{"x":1}');
    expect(result.value.tags).toBe('brillante');

    expect(getPreset(db, preset.id)).toBeDefined();
  });

  it('devuelve 404 si el preset no existe', () => {
    const result = duplicatePreset(formData({ id: randomUUID() }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(404);
  });
});

describe('deletePresetById', () => {
  it('elimina el preset', () => {
    const preset = createPreset(db, { name: 'Efímero', algorithm: 1, data: '{}' });

    const result = deletePresetById(formData({ id: preset.id }));

    expect(result.ok).toBe(true);
    expect(getPreset(db, preset.id)).toBeUndefined();
  });

  it('devuelve 404 si el preset no existe', () => {
    const result = deletePresetById(formData({ id: randomUUID() }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(404);
  });

  it('rechaza un id ausente sin tocar la base', () => {
    const preset = createPreset(db, { name: 'Sigue acá', algorithm: 1, data: '{}' });

    const result = deletePresetById(new FormData());

    expect(result.ok).toBe(false);
    expect(getPreset(db, preset.id)).toBeDefined();
  });
});
