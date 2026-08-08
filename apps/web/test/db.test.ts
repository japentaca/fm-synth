import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { createPreset, openDatabase } from '../src/lib/server/db';

let dir: string;
let dbPath: string;
let db: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fm-synth-db-'));
  dbPath = join(dir, `${randomUUID()}.db`);
  db = openDatabase(dbPath);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('openDatabase', () => {
  it('arranca en modo WAL con claves foráneas activas', () => {
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('crea el esquema de §4.2 sin desviaciones', () => {
    const columns = db.prepare('PRAGMA table_info(presets)').all() as Array<{
      name: string;
      type: string;
      notnull: number;
      pk: number;
    }>;

    expect(columns.map((c) => [c.name, c.type, c.notnull, c.pk])).toEqual([
      ['id', 'TEXT', 0, 1],
      ['name', 'TEXT', 1, 0],
      ['author', 'TEXT', 0, 0],
      ['algorithm', 'INTEGER', 1, 0],
      ['data', 'TEXT', 1, 0],
      ['tags', 'TEXT', 0, 0],
      ['is_public', 'INTEGER', 1, 0],
      ['created_at', 'INTEGER', 1, 0],
      ['updated_at', 'INTEGER', 1, 0]
    ]);

    const indexes = (db.prepare('PRAGMA index_list(presets)').all() as Array<{ name: string }>)
      .map((i) => i.name)
      .filter((name) => !name.startsWith('sqlite_autoindex_'))
      .sort();
    expect(indexes).toEqual(['idx_presets_algorithm', 'idx_presets_updated']);

    const fts = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'presets_fts'")
      .get();
    expect(fts).toBeDefined();
  });
});

describe('presets_fts', () => {
  it('queda consistente tras insert sin reindexado explícito', () => {
    const preset = createPreset(db, {
      name: 'Bell Pluck',
      algorithm: 5,
      data: '{}',
      tags: 'campana'
    });

    const hit = db
      .prepare('SELECT rowid FROM presets_fts WHERE presets_fts MATCH ?')
      .get('Bell') as { rowid: number } | undefined;
    expect(hit).toBeDefined();

    const row = db.prepare('SELECT rowid FROM presets WHERE id = ?').get(preset.id) as {
      rowid: number;
    };
    expect(hit?.rowid).toBe(row.rowid);
  });

  it('queda consistente tras update sin reindexado explícito', () => {
    const preset = createPreset(db, { name: 'Old Name', algorithm: 1, data: '{}' });

    db.prepare('UPDATE presets SET name = ?, updated_at = ? WHERE id = ?').run(
      'New Name',
      Date.now(),
      preset.id
    );

    const stale = db
      .prepare('SELECT rowid FROM presets_fts WHERE presets_fts MATCH ?')
      .get('Old');
    expect(stale).toBeUndefined();

    const fresh = db
      .prepare('SELECT rowid FROM presets_fts WHERE presets_fts MATCH ?')
      .get('New');
    expect(fresh).toBeDefined();
  });

  it('queda consistente tras delete sin reindexado explícito', () => {
    const preset = createPreset(db, { name: 'Gone Soon', algorithm: 1, data: '{}' });

    db.prepare('DELETE FROM presets WHERE id = ?').run(preset.id);

    const hit = db
      .prepare('SELECT rowid FROM presets_fts WHERE presets_fts MATCH ?')
      .get('Gone');
    expect(hit).toBeUndefined();
  });
});

describe('createPreset', () => {
  it('escribe is_public en 1 siempre, y author/tags como texto libre opcional', () => {
    const withExtras = createPreset(db, {
      name: 'Full',
      author: 'jntaca',
      algorithm: 3,
      data: '{}',
      tags: 'brillante, metalico'
    });
    expect(withExtras.is_public).toBe(1);
    expect(withExtras.author).toBe('jntaca');
    expect(withExtras.tags).toBe('brillante, metalico');

    const minimal = createPreset(db, { name: 'Minimal', algorithm: 1, data: '{}' });
    expect(minimal.is_public).toBe(1);
    expect(minimal.author).toBeNull();
    expect(minimal.tags).toBeNull();

    const stored = db.prepare('SELECT is_public FROM presets WHERE id = ?').get(minimal.id) as {
      is_public: number;
    };
    expect(stored.is_public).toBe(1);
  });
});

describe('openDatabase path handling', () => {
  it('crea el directorio de destino si no existe', () => {
    const nestedPath = join(dir, 'nested', 'sub', 'fm-synth.db');
    const nested = openDatabase(nestedPath);
    nested.close();
    expect(existsSync(nestedPath)).toBe(true);
  });
});
