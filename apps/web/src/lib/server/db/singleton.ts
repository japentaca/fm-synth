import type Database from 'better-sqlite3';
import { openDatabase } from './connection';

let db: Database.Database | undefined;

/** Conexión compartida por todas las rutas del proceso persistente (RT-6): se abre una sola vez. */
export function getDatabase(): Database.Database {
  if (db === undefined) {
    db = openDatabase();
  }
  return db;
}

/** Sólo para tests: hace que la próxima getDatabase() devuelva `next` (o abra una nueva si se omite). */
export function resetDatabaseForTests(next?: Database.Database): void {
  db = next;
}
