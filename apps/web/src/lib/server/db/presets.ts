import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';

export interface CreatePresetInput {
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
