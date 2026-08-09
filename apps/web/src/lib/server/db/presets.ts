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

/** Portada de la biblioteca (§4.3 `/`): los más recientes entre los públicos. */
export function listRecentPublicPresets(db: Database.Database, limit: number): Preset[] {
  return db
    .prepare('SELECT * FROM presets WHERE is_public = 1 ORDER BY updated_at DESC LIMIT ?')
    .all(limit) as Preset[];
}

/**
 * Cada palabra del texto de búsqueda se cita como frase literal de fts5, unidas por AND: un
 * término que el usuario tipe como sintaxis de fts5 (`OR`, `NOT`, `col:`, `*`, paréntesis) se
 * busca tal cual en vez de reinterpretarse como operador, así una búsqueda con esos caracteres
 * no tira una excepción de sintaxis MATCH ni cambia el sentido de la consulta.
 */
function toFtsPhraseQuery(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .map((token) => `"${token.replace(/"/g, '""')}"`)
    .join(' AND ');
}

export interface SearchPresetsOptions {
  text?: string;
  algorithm?: number;
}

/** RF-32: listado filtrado por topología y/o buscado por texto sobre nombre y etiquetas. */
export function searchPresets(db: Database.Database, options: SearchPresetsOptions): Preset[] {
  const text = options.text?.trim();
  const params: unknown[] = [];
  let sql: string;

  if (text !== undefined && text.length > 0) {
    sql = `SELECT presets.* FROM presets
           JOIN presets_fts ON presets_fts.rowid = presets.rowid
           WHERE presets_fts MATCH ?`;
    params.push(toFtsPhraseQuery(text));
    if (options.algorithm !== undefined) {
      sql += ' AND presets.algorithm = ?';
      params.push(options.algorithm);
    }
    sql += ' ORDER BY presets.updated_at DESC';
  } else if (options.algorithm !== undefined) {
    sql = 'SELECT * FROM presets WHERE algorithm = ? ORDER BY updated_at DESC';
    params.push(options.algorithm);
  } else {
    sql = 'SELECT * FROM presets ORDER BY updated_at DESC';
  }

  return db.prepare(sql).all(...params) as Preset[];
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
