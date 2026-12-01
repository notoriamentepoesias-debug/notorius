import path from 'node:path'
import { mkdirSync } from 'node:fs'
import { openDatabase, type DB } from './db/database'
import { Store } from './services/store'
import { Production } from './services/production'
import { Library } from './services/library'
import { Media } from './services/media'
import { Publishing, Thumbnails } from './services/publishing'
import { JobManager } from './jobs/jobs'
import { BackupManager } from './backup/backup'
import { seedIfFirstRun } from './seed'

/** Núcleo do app, independente do Electron (usado também pelos testes). */
export class AppContext {
  db!: DB
  store!: Store
  prod!: Production
  library!: Library
  backups: BackupManager
  jobs: JobManager
  media: Media
  publishing: Publishing
  thumbs: Thumbnails
  readonly dbFile: string
  readonly workspace: string

  constructor(public dataDir: string, opts: { workersDir?: string } = {}) {
    mkdirSync(path.join(dataDir, 'data'), { recursive: true })
    this.dbFile = path.join(dataDir, 'data', 'dourado.db')
    this.workspace = path.join(dataDir, 'workspace')
    mkdirSync(this.workspace, { recursive: true })
    this.open()
    this.backups = new BackupManager({
      db: () => this.db,
      dbFile: this.dbFile,
      close: () => this.db.close(),
      reopen: () => this.open(),
      settings: () => this.store.getSettings(),
      audit: (action, details) => this.store.audit(action, 'backup', null, details, 'sistema')
    }, path.join(dataDir, 'backups'))
    this.jobs = new JobManager(() => this.db, 1)
    const workers = opts.workersDir ?? path.resolve(__dirname, '../../workers')
    this.media = new Media(() => this.db, () => this.store, this.jobs, this.workspace, workers)
    this.publishing = new Publishing(() => this.db, () => this.store, () => this.prod, this.workspace)
    this.thumbs = new Thumbnails(() => this.store, this.workspace)
  }

  private open() {
    this.db = openDatabase(this.dbFile)
    const prevOnChange = this.store?.onChange
    this.store = new Store(this.db)
    if (prevOnChange) this.store.onChange = prevOnChange
    this.prod = new Production(this.db, this.store)
    this.library = new Library(this.db, this.store)
    seedIfFirstRun(this.db, this.store)
  }

  close() { this.backups.stop(); this.jobs?.stopAll(); try { this.db.close() } catch { /* já fechado */ } }
}
