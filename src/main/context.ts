import path from 'node:path'
import { mkdirSync } from 'node:fs'
import { openDatabase, type DB } from './db/database'
import { Store } from './services/store'
import { BackupManager } from './backup/backup'
import { seedIfFirstRun } from './seed'

/** Núcleo do app, independente do Electron (usado também pelos testes). */
export class AppContext {
  db!: DB
  store!: Store
  backups: BackupManager
  readonly dbFile: string

  constructor(public dataDir: string) {
    mkdirSync(path.join(dataDir, 'data'), { recursive: true })
    this.dbFile = path.join(dataDir, 'data', 'dourado.db')
    this.open()
    this.backups = new BackupManager({
      db: () => this.db,
      dbFile: this.dbFile,
      close: () => this.db.close(),
      reopen: () => this.open(),
      settings: () => this.store.getSettings(),
      audit: (action, details) => this.store.audit(action, 'backup', null, details, 'sistema')
    }, path.join(dataDir, 'backups'))
  }

  private open() {
    this.db = openDatabase(this.dbFile)
    const prevOnChange = this.store?.onChange
    this.store = new Store(this.db)
    if (prevOnChange) this.store.onChange = prevOnChange
    seedIfFirstRun(this.db, this.store)
  }

  close() { this.backups.stop(); try { this.db.close() } catch { /* já fechado */ } }
}
