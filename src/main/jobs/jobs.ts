import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import type { DB } from '../db/database'

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
export interface JobCtx {
  signal: AbortSignal
  progress(p: number | null): void
  /** Executa processo sem shell; mata ao cancelar; retorna stdout. */
  run(exe: string, args: string[], opts?: { cwd?: string; onLine?: (line: string) => void; timeoutMs?: number; captureStderr?: boolean }): Promise<string>
}
type Runner = (ctx: JobCtx) => Promise<unknown>
type Row = Record<string, any>
const now = () => new Date().toISOString()

/** Remove caminhos de usuário e limita tamanho de mensagens de erro. */
export const sanitize = (s: string) => s.replace(/[A-Z]:\\Users\\[^\\\s]+/gi, '%USERPROFILE%').slice(-1500)

export class JobManager {
  private queue: { id: string; run: Runner }[] = []
  private active = new Map<string, AbortController>()
  private lastProgressWrite = new Map<string, number>()
  onUpdate: () => void = () => {}

  constructor(private db: DB | (() => DB), private concurrency = 1) {
    // recuperação após crash: nada fica "rodando" para sempre
    this.d().prepare(`UPDATE jobs SET status='failed', error='Interrompido: o aplicativo foi fechado antes de terminar.', finished_at=? WHERE status IN ('queued','running')`).run(now())
  }
  private d() { return typeof this.db === 'function' ? this.db() : this.db }

  enqueue(kind: string, label: string, input: object, run: Runner): string {
    const id = randomUUID()
    this.d().prepare("INSERT INTO jobs(id,kind,status,progress,label,input,created_at) VALUES (?,?,'queued',NULL,?,?,?)").run(id, kind, label.slice(0, 200), JSON.stringify(input), now())
    this.queue.push({ id, run })
    this.onUpdate()
    setImmediate(() => this.pump())
    return id
  }

  private pump() {
    while (this.active.size < this.concurrency && this.queue.length) {
      const next = this.queue.shift()!
      void this.execute(next.id, next.run)
    }
  }

  private async execute(id: string, run: Runner) {
    const ac = new AbortController()
    this.active.set(id, ac)
    this.d().prepare("UPDATE jobs SET status='running', started_at=? WHERE id=?").run(now(), id)
    this.onUpdate()
    const ctx: JobCtx = {
      signal: ac.signal,
      progress: (p) => {
        const t = Date.now()
        if (p !== null && p < 1 && t - (this.lastProgressWrite.get(id) ?? 0) < 400) return
        this.lastProgressWrite.set(id, t)
        this.d().prepare('UPDATE jobs SET progress=? WHERE id=?').run(p === null ? null : Math.max(0, Math.min(1, p)), id)
        this.onUpdate()
      },
      run: (exe, args, opts = {}) => new Promise((resolve, reject) => {
        if (ac.signal.aborted) return reject(new Error('Cancelado.'))
        const child = spawn(exe, args, { cwd: opts.cwd, windowsHide: true, shell: false })
        let out = '', err = '', buf = ''
        const kill = () => { try { child.kill() } catch { /* já saiu */ } }
        ac.signal.addEventListener('abort', kill, { once: true })
        const timer = opts.timeoutMs ? setTimeout(() => { err += '\nTempo limite excedido.'; kill() }, opts.timeoutMs) : null
        child.stdout.on('data', (c: Buffer) => {
          const s = c.toString('utf8'); out += s; if (out.length > 2_000_000) out = out.slice(-1_000_000)
          if (opts.onLine) { buf += s; const lines = buf.split(/\r?\n/); buf = lines.pop()!; lines.forEach(opts.onLine) }
        })
        child.stderr.on('data', (c: Buffer) => { err += c.toString('utf8'); if (err.length > 200000) err = err.slice(-100000) })
        child.on('error', (e) => { if (timer) clearTimeout(timer); reject(new Error(`Não foi possível iniciar ${exe}: ${e.message}`)) })
        child.on('close', (code) => {
          if (timer) clearTimeout(timer)
          ac.signal.removeEventListener('abort', kill)
          if (ac.signal.aborted) return reject(new Error('Cancelado.'))
          code === 0 ? resolve(opts.captureStderr ? out + '\n' + err : out) : reject(new Error(sanitize(`Processo terminou com código ${code}. ${err.trim().split('\n').slice(-6).join('\n')}`)))
        })
      })
    }
    try {
      const output = await run(ctx)
      this.d().prepare("UPDATE jobs SET status='succeeded', progress=1, output=?, finished_at=? WHERE id=?").run(JSON.stringify(output ?? null), now(), id)
    } catch (e) {
      const cancelled = ac.signal.aborted
      this.d().prepare('UPDATE jobs SET status=?, error=?, finished_at=? WHERE id=?').run(cancelled ? 'cancelled' : 'failed', cancelled ? 'Cancelado pelo usuário.' : sanitize(String((e as Error).message)), now(), id)
    } finally {
      this.active.delete(id); this.lastProgressWrite.delete(id)
      this.onUpdate()
      this.pump()
    }
  }

  cancel(id: string) {
    const qi = this.queue.findIndex((q) => q.id === id)
    if (qi >= 0) {
      this.queue.splice(qi, 1)
      this.d().prepare("UPDATE jobs SET status='cancelled', error='Cancelado antes de iniciar.', finished_at=? WHERE id=?").run(now(), id)
      this.onUpdate(); return true
    }
    const ac = this.active.get(id)
    if (ac) { ac.abort(); return true }
    return false
  }

  list(limit = 50) {
    return (this.d().prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?').all(limit) as Row[]).map((r) => ({
      id: r.id as string, kind: r.kind as string, label: r.label as string, status: r.status as JobStatus, progress: r.progress as number | null,
      output: r.output ? JSON.parse(r.output) : null, error: r.error as string | null, createdAt: r.created_at as string, finishedAt: r.finished_at as string | null
    }))
  }
  get(id: string) { return this.list(500).find((j) => j.id === id) ?? null }

  /** Aguarda término (usado em testes e smoke). */
  async wait(id: string, timeoutMs = 600_000) {
    const t0 = Date.now()
    while (Date.now() - t0 < timeoutMs) {
      const j = this.get(id)
      if (j && !['queued', 'running'].includes(j.status)) return j
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('Tempo esgotado aguardando job.')
  }
  stopAll() { for (const ac of this.active.values()) ac.abort(); this.queue = [] }
}
