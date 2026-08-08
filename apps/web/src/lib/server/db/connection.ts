import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { applySchema } from './schema';

// RT-6: despliegue con proceso persistente y acceso a sistema de archivos.
export const DEFAULT_DATABASE_PATH = 'data/fm-synth.db';

export function openDatabase(
  path: string = process.env['DATABASE_PATH'] ?? DEFAULT_DATABASE_PATH
): Database.Database {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }

  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  applySchema(db);

  return db;
}
