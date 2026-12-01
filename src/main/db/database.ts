import { DatabaseSync } from 'node:sqlite'
import { MIGRATIONS } from './migrations'

export type DB = DatabaseSync

export function openDatabase(file: string): DB {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;')
  migrate(db)
  return db
}

export function migrate(db: DB): number {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
  const row = db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get() as { v: number }
  let applied = 0
  for (const m of MIGRATIONS) {
    if (m.version <= row.v) continue
    db.exec('BEGIN')
    try {
      db.exec(m.sql)
      db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)').run(m.version, new Date().toISOString())
      db.exec('COMMIT')
      applied++
    } catch (e) {
      db.exec('ROLLBACK')
      throw new Error(`Falha na migração ${m.version}: ${(e as Error).message}`)
    }
  }
  return applied
}

export function tx<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try { const r = fn(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e }
}
