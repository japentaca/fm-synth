import type Database from 'better-sqlite3';

// Esquema de §4.2 del SPEC, sin desviaciones.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS presets (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  author      TEXT,
  algorithm   INTEGER NOT NULL,   -- desnormalizado desde data, para filtrado
  data        TEXT NOT NULL,      -- Patch serializado
  tags        TEXT,
  is_public   INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_presets_algorithm ON presets(algorithm);
CREATE INDEX IF NOT EXISTS idx_presets_updated   ON presets(updated_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS presets_fts USING fts5(
  name, tags, content=presets, content_rowid=rowid
);
`;

// presets_fts es external content (AD-23): no se reindexa sola, hace falta
// espejar cada mutación de presets con los comandos especiales de fts5
// ('delete' antes de reinsertar en el update).
const TRIGGERS = `
CREATE TRIGGER IF NOT EXISTS presets_ai AFTER INSERT ON presets BEGIN
  INSERT INTO presets_fts(rowid, name, tags) VALUES (new.rowid, new.name, new.tags);
END;

CREATE TRIGGER IF NOT EXISTS presets_ad AFTER DELETE ON presets BEGIN
  INSERT INTO presets_fts(presets_fts, rowid, name, tags) VALUES ('delete', old.rowid, old.name, old.tags);
END;

CREATE TRIGGER IF NOT EXISTS presets_au AFTER UPDATE ON presets BEGIN
  INSERT INTO presets_fts(presets_fts, rowid, name, tags) VALUES ('delete', old.rowid, old.name, old.tags);
  INSERT INTO presets_fts(rowid, name, tags) VALUES (new.rowid, new.name, new.tags);
END;
`;

export function applySchema(db: Database.Database): void {
  db.exec(SCHEMA);
  db.exec(TRIGGERS);
}
