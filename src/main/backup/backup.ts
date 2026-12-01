import { DatabaseSync } from 'node:sqlite'
import { promises as fsp, existsSync } from 'node:fs'
import path from 'node:path'
import type { DB } from '../db/database'
import { sha256File } from '../services/store'
import type { BackupInfo, BackupPreview, Settings } from '../../shared/contracts'

export type BackupKind = 'auto' | 'daily' | 'manual' | 'pre-restore'
const NAME_RE = /^ds-(\d{8}-\d{6}-\d{3})-(auto|daily|manual|pre-restore)\.db$/

export interface BackupHost {
  db(): DB
  dbFile: string
  /** fecha a conexão principal (checkpoint do WAL) */
  close(): void
  /** reabre e migra a conexão principal */
  reopen(): void
  settings(): Settings
  audit(action: string, details: object): void
}

const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').replace(/\.(\d{3})Z$/, '-$1')

function integrity(file: string): string {
  const db = new DatabaseSync(file, { readOnly: true })
  try { return ((db.prepare('PRAGMA integrity_check').get() as any).integrity_check as string) } finally { db.close() }
}

export class BackupManager {
  private timer: NodeJS.Timeout | null = null
  private debounce: NodeJS.Timeout | null = null
  private running: Promise<BackupInfo> | null = null
  lastError: string | null = null

  constructor(private host: BackupHost, public dir: string) {}

  async init() { await fsp.mkdir(this.dir, { recursive: true }); await this.cleanupTemp() }

  private async cleanupTemp() {
    for (const f of await fsp.readdir(this.dir)) if (f.startsWith('.tmp-')) await fsp.rm(path.join(this.dir, f), { force: true })
  }

  /** Backup consistente: VACUUM INTO arquivo temporário → integrity_check → SHA256 → rename atômico → manifesto. */
  create(kind: BackupKind): Promise<BackupInfo> {
    // serializa execuções concorrentes
    const run = async () => {
      const created = new Date()
      const name = `ds-${stamp(created)}-${kind}.db`
      const tmp = path.join(this.dir, `.tmp-${name}`)
      const final = path.join(this.dir, name)
      try {
        this.host.db().exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`)
        const ok = integrity(tmp)
        if (ok !== 'ok') throw new Error(`Verificação de integridade falhou: ${ok}`)
        const sha = await sha256File(tmp)
        const size = (await fsp.stat(tmp)).size
        await fsp.rename(tmp, final)
        const info: BackupInfo = { file: name, createdAt: created.toISOString(), kind, size, sha256: sha, verified: true }
        await fsp.writeFile(final + '.json', JSON.stringify({ ...info, app: 'DouradoStudio', schema: 1 }, null, 2))
        await this.copyExternal(final)
        await this.rotate()
        this.lastError = null
        this.host.audit('backup', { file: name, kind, size })
        return info
      } catch (e) {
        await fsp.rm(tmp, { force: true })
        this.lastError = (e as Error).message
        this.host.audit('backup_failed', { kind, error: this.lastError })
        throw e
      }
    }
    const p = (this.running ?? Promise.resolve()).catch(() => {}).then(run)
    this.running = p
    return p
  }

  private async copyExternal(file: string) {
    const ext = this.host.settings().externalBackupDir
    if (!ext) return
    try {
      await fsp.mkdir(ext, { recursive: true })
      await fsp.copyFile(file, path.join(ext, path.basename(file)))
      await fsp.copyFile(file + '.json', path.join(ext, path.basename(file) + '.json'))
    } catch (e) {
      this.lastError = `Backup salvo localmente, mas a cópia externa falhou: ${(e as Error).message}`
    }
  }

  async list(): Promise<BackupInfo[]> {
    const out: BackupInfo[] = []
    for (const f of await fsp.readdir(this.dir)) {
      if (!NAME_RE.test(f)) continue
      try {
        const m = JSON.parse(await fsp.readFile(path.join(this.dir, f + '.json'), 'utf8'))
        out.push({ file: f, createdAt: m.createdAt, kind: m.kind, size: m.size, sha256: m.sha256, verified: m.verified })
      } catch {
        const st = await fsp.stat(path.join(this.dir, f))
        out.push({ file: f, createdAt: st.mtime.toISOString(), kind: NAME_RE.exec(f)![2], size: st.size, sha256: '', verified: false })
      }
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.file.localeCompare(a.file))
  }

  private resolve(file: string): string {
    if (!NAME_RE.test(file)) throw new Error('Nome de backup inválido.')
    return path.join(this.dir, file)
  }

  /** Confere hash do manifesto e integridade antes de qualquer restauração. */
  async verify(file: string): Promise<{ ok: boolean; reason: string }> {
    const full = this.resolve(file)
    if (!existsSync(full)) return { ok: false, reason: 'Arquivo não encontrado.' }
    let manifest: any
    try { manifest = JSON.parse(await fsp.readFile(full + '.json', 'utf8')) } catch { return { ok: false, reason: 'Manifesto ausente ou ilegível.' } }
    const sha = await sha256File(full)
    if (sha !== manifest.sha256) return { ok: false, reason: 'SHA256 não confere com o manifesto (arquivo alterado ou corrompido).' }
    const ig = integrity(full)
    return ig === 'ok' ? { ok: true, reason: 'ok' } : { ok: false, reason: `integrity_check: ${ig}` }
  }

  async preview(file: string): Promise<BackupPreview> {
    const v = await this.verify(file).catch((e) => ({ ok: false, reason: (e as Error).message }))
    if (!v.ok) return { file, ok: false, integrity: v.reason, counts: {}, createdAt: null, error: v.reason }
    const db = new DatabaseSync(this.resolve(file), { readOnly: true })
    try {
      const counts: Record<string, number> = {}
      for (const t of ['projects', 'profiles', 'episodes', 'assets', 'audit_log'])
        counts[t] = (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as any).n
      const last = db.prepare('SELECT MAX(at) m FROM audit_log').get() as any
      return { file, ok: true, integrity: 'ok', counts, createdAt: last?.m ?? null }
    } finally { db.close() }
  }

  /** Restaura após verificação. Cria backup 'pre-restore' do estado atual antes de substituir. */
  async restore(file: string, confirm: string): Promise<{ safetyBackup: string }> {
    if (confirm !== 'RESTAURAR') throw new Error('Confirmação ausente: digite RESTAURAR.')
    const v = await this.verify(file)
    if (!v.ok) throw new Error(`Backup inválido: ${v.reason}`)
    const safety = await this.create('pre-restore')
    const src = this.resolve(file)
    const target = this.host.dbFile
    const staging = target + '.restore-tmp'
    await fsp.copyFile(src, staging)
    if (integrity(staging) !== 'ok') { await fsp.rm(staging, { force: true }); throw new Error('Cópia de restauração corrompida; nada foi alterado.') }
    this.host.close()
    try {
      await fsp.rm(target + '-wal', { force: true })
      await fsp.rm(target + '-shm', { force: true })
      await fsp.rename(staging, target)
    } finally {
      this.host.reopen()
    }
    this.host.audit('restore', { from: file, safetyBackup: safety.file })
    return { safetyBackup: safety.file }
  }

  /** Retenção: N automáticos, N diários, 20 manuais, 10 pré-restauração e limite total de disco. */
  async rotate() {
    const s = this.host.settings()
    const all = await this.list()
    const keep: Record<string, number> = { auto: s.backupHourlyKeep, daily: s.backupDailyKeep, manual: 20, 'pre-restore': 10 }
    const seen: Record<string, number> = {}
    const remove = new Set<string>()
    for (const b of all) { seen[b.kind] = (seen[b.kind] ?? 0) + 1; if (seen[b.kind] > (keep[b.kind] ?? 10)) remove.add(b.file) }
    let total = all.filter((b) => !remove.has(b.file)).reduce((a, b) => a + b.size, 0)
    const limit = s.backupMaxMB * 1024 * 1024
    for (const b of [...all].reverse()) {
      if (total <= limit) break
      if (remove.has(b.file) || all[0].file === b.file) continue // sempre mantém o mais recente
      if (b.kind === 'manual') continue
      remove.add(b.file); total -= b.size
    }
    for (const f of remove) {
      await fsp.rm(path.join(this.dir, f), { force: true })
      await fsp.rm(path.join(this.dir, f + '.json'), { force: true })
    }
  }

  private async scheduledRun() {
    const today = new Date().toISOString().slice(0, 10)
    const hasDaily = (await this.list()).some((b) => b.kind === 'daily' && b.createdAt.startsWith(today))
    await this.create(hasDaily ? 'auto' : 'daily').catch(() => {})
  }

  /** Backup periódico (padrão 1h) + backup coalescido 90s após alterações. */
  start() {
    this.stop()
    const ms = this.host.settings().backupIntervalHours * 3600_000
    this.timer = setInterval(() => void this.scheduledRun(), ms)
    void this.scheduledRun()
  }
  notifyChange(delayMs = 90_000) {
    if (this.debounce) clearTimeout(this.debounce)
    this.debounce = setTimeout(() => void this.create('auto').catch(() => {}), delayMs)
  }
  stop() {
    if (this.timer) clearInterval(this.timer)
    if (this.debounce) clearTimeout(this.debounce)
    this.timer = this.debounce = null
  }
}
