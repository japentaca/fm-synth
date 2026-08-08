import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';

export interface CreatePresetInput {
  name: string;
  author?: string | null;
  algorithm: number;
  data: string;
  tags?: string | null;
}

export interface UpdatePresetInput {
  name: string;
  author?: string | null;
  algorithm: number;
  data: string;
  tags?: string | null;
}

export interface Preset {
  id: string;
  name: string;
  author: string | null;
  algorithm: number;
  data: string;
  tags: string | null;
  is_public: number;
  created_at: number;
  updated_at: number;
}

/**
 * H-2: author y tags son texto libre opcional de quien guarda; is_public se
 * escribe siempre en 1 sin importar el input. Los tres existen para
 * atribución y búsqueda, nunca para autorización — ninguna ruta debe leer
 * is_public como si fuera un control de acceso.
 */
export function createPreset(db: Database.Database, input: CreatePresetInput): Preset {
  const now = Date.now();
  const preset: Preset = {
    id: randomUUID(),
    name: input.name,
    author: input.author ?? null,
    algorithm: input.algorithm,
    data: input.data,
    tags: input.tags ?? null,
    is_public: 1,
    created_at: now,
    updated_at: now
  };

  db.prepare(
    `INSERT INTO presets (id, name, author, algorithm, data, tags, is_public, created_at, updated_at)
     VALUES (@id, @name, @author, @algorithm, @data, @tags, @is_public, @created_at, @updated_at)`
  ).run(preset);

  return preset;
}

/** Presets recientes primero (RF-32: la biblioteca lista por topología y busca por texto). */
export function listPresets(db: Database.Database, algorithm?: number): Preset[] {
  if (algorithm === undefined) {
    return db.prepare('SELECT * FROM presets ORDER BY updated_at DESC').all() as Preset[];
  }
  return db
    .prepare('SELECT * FROM presets WHERE algorithm = ? ORDER BY updated_at DESC')
    .all(algorithm) as Preset[];
}

export function getPreset(db: Database.Database, id: string): Preset | undefined {
  return db.prepare('SELECT * FROM presets WHERE id = ?').get(id) as Preset | undefined;
}

/** Guarda, renombra o duplica según lo que traiga `input` — es siempre el mismo id (RF-31). */
export function updatePreset(
  db: Database.Database,
  id: string,
  input: UpdatePresetInput
): Preset | undefined {
  const existing = getPreset(db, id);
  if (existing === undefined) return undefined;

  const preset: Preset = {
    id,
    name: input.name,
    author: input.author ?? null,
    algorithm: input.algorithm,
    data: input.data,
    tags: input.tags ?? null,
    is_public: existing.is_public,
    created_at: existing.created_at,
    updated_at: Date.now()
  };

  db.prepare(
    `UPDATE presets SET name = @name, author = @author, algorithm = @algorithm, data = @data,
       tags = @tags, updated_at = @updated_at
     WHERE id = @id`
  ).run(preset);

  return preset;
}

export function deletePreset(db: Database.Database, id: string): boolean {
  const result = db.prepare('DELETE FROM presets WHERE id = ?').run(id);
  return result.changes > 0;
}
