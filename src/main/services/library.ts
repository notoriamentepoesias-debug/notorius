import { randomUUID, createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { DB } from '../db/database'
import { tx } from '../db/database'
import type { Store } from './store'

const now = () => new Date().toISOString()
type Row = Record<string, any>
const t = (n: number) => z.string().trim().max(n)

export const PROMPT_TOOLS = ['geral', 'Claude Code', 'Codex', 'Blender', 'Flow', 'Wan', 'Dreamina', 'MAIA'] as const
const PromptInput = z.object({
  id: z.string().uuid().optional(), title: t(200).min(1, 'Título obrigatório'), category: t(60).default('geral'),
  targetTool: t(60).default('geral'), projectId: z.string().uuid().nullable().default(null), favorite: z.boolean().default(false),
  tags: z.array(t(40)).max(30).default([]), body: t(50000).min(1, 'Texto do prompt obrigatório'), note: t(1000).default('')
})

/** Variáveis no formato {{nome}}. */
export const promptVariables = (body: string) => [...new Set([...body.matchAll(/\{\{\s*([\w.-]{1,40})\s*\}\}/g)].map((m) => m[1]))]
export const fillPrompt = (body: string, vars: Record<string, string>) => body.replace(/\{\{\s*([\w.-]{1,40})\s*\}\}/g, (m, k) => (k in vars ? vars[k] : m))

const toPrompt = (r: Row) => ({
  id: r.id as string, title: r.title as string, category: r.category as string, targetTool: r.target_tool as string,
  projectId: r.project_id as string | null, favorite: !!r.favorite, tags: JSON.parse(r.tags) as string[],
  version: r.version as number, body: r.body as string, rating: r.rating as number | null, note: r.note as string,
  variables: promptVariables(r.body), updatedAt: r.updated_at as string
})

/** Frontmatter YAML simples (somente chaves de 1 nível: name, description, ...). Não executa nada. */
export function parseFrontmatter(src: string): { meta: Record<string, string>; body: string } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src)
  if (!m) return { meta: {}, body: src }
  const meta: Record<string, string> = {}
  let key = ''
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (kv) { key = kv[1]; meta[key] = kv[2].replace(/^["']|["']$/g, '').replace(/^[>|]-?\s*$/, '') }
    else if (key && /^\s+\S/.test(line)) meta[key] = (meta[key] ? meta[key] + ' ' : '') + line.trim()
  }
  return { meta, body: src.slice(m[0].length) }
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '__pycache__', '.venv', 'venv', 'site-packages'])
const MAX_SKILL_BYTES = 256 * 1024

export class Library {
  constructor(private db: DB, private store: Store) {}

  // ---------- Prompts ----------
  listPrompts(filter: { q?: string; tool?: string; favorite?: boolean } = {}) {
    const rows = this.db.prepare(`SELECT p.*, v.version, v.body, v.rating, v.note FROM prompts p
      JOIN prompt_versions v ON v.prompt_id=p.id AND v.version=(SELECT MAX(version) FROM prompt_versions WHERE prompt_id=p.id)
      ORDER BY p.favorite DESC, p.updated_at DESC`).all() as Row[]
    const q = filter.q?.toLowerCase().trim()
    return rows.map(toPrompt).filter((p) => (!filter.tool || p.targetTool === filter.tool) && (!filter.favorite || p.favorite) &&
      (!q || p.title.toLowerCase().includes(q) || p.body.toLowerCase().includes(q) || p.tags.some((x) => x.toLowerCase().includes(q))))
  }
  savePrompt(input: unknown) {
    const p = PromptInput.parse(input)
    const t0 = now()
    let id = p.id
    tx(this.db, () => {
      if (id) {
        const cur = this.db.prepare('SELECT 1 FROM prompts WHERE id=?').get(id)
        if (!cur) throw new Error('Prompt não encontrado.')
        this.db.prepare('UPDATE prompts SET title=?,category=?,target_tool=?,project_id=?,favorite=?,tags=?,updated_at=? WHERE id=?')
          .run(p.title, p.category, p.targetTool, p.projectId, p.favorite ? 1 : 0, JSON.stringify(p.tags), t0, id)
      } else {
        id = randomUUID()
        this.db.prepare('INSERT INTO prompts(id,title,category,target_tool,project_id,favorite,tags,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(id, p.title, p.category, p.targetTool, p.projectId, p.favorite ? 1 : 0, JSON.stringify(p.tags), t0, t0)
      }
      const last = this.db.prepare('SELECT version, body FROM prompt_versions WHERE prompt_id=? ORDER BY version DESC LIMIT 1').get(id) as Row | undefined
      if (!last || last.body !== p.body)
        this.db.prepare('INSERT INTO prompt_versions(id,prompt_id,version,body,note,created_at) VALUES (?,?,?,?,?,?)').run(randomUUID(), id, (last?.version ?? 0) + 1, p.body, p.note, t0)
      this.store.audit(p.id ? 'update' : 'create', 'prompt', id!, { title: p.title })
    })
    return this.listPrompts().find((x) => x.id === id)!
  }
  promptVersions(id: string) {
    return (this.db.prepare('SELECT version, body, note, rating, created_at FROM prompt_versions WHERE prompt_id=? ORDER BY version DESC').all(id) as Row[])
      .map((r) => ({ version: r.version as number, body: r.body as string, note: r.note as string, rating: r.rating as number | null, createdAt: r.created_at as string }))
  }
  ratePrompt(id: string, rating: number, note: string) {
    if (!(rating >= 1 && rating <= 5)) throw new Error('Nota de 1 a 5.')
    const r = this.db.prepare('UPDATE prompt_versions SET rating=?, note=? WHERE prompt_id=? AND version=(SELECT MAX(version) FROM prompt_versions WHERE prompt_id=?)')
      .run(Math.round(rating), String(note).slice(0, 1000), id, id)
    if (!r.changes) throw new Error('Prompt não encontrado.')
    this.store.audit('rate', 'prompt', id, { rating })
  }
  deletePrompt(id: string) {
    if (!this.db.prepare('DELETE FROM prompts WHERE id=?').run(id).changes) throw new Error('Prompt não encontrado.')
    this.store.audit('delete', 'prompt', id)
  }
  exportPrompts(format: 'json' | 'md') {
    const all = this.listPrompts()
    if (format === 'json') return JSON.stringify({ app: 'DouradoStudio', kind: 'prompts', exportedAt: now(), prompts: all.map(({ variables, ...p }) => p) }, null, 2)
    return all.map((p) => `---\ntitle: ${p.title}\ncategory: ${p.category}\ntool: ${p.targetTool}\ntags: ${p.tags.join(', ')}\nversion: ${p.version}\n---\n${p.body}\n`).join('\n')
  }
  importPrompts(content: string) {
    let items: any[] = []
    const trimmed = content.trim()
    if (trimmed.startsWith('{')) {
      const j = JSON.parse(trimmed)
      if (!Array.isArray(j?.prompts)) throw new Error('JSON sem lista "prompts".')
      items = j.prompts
    } else {
      for (const chunk of trimmed.split(/\n(?=---\r?\ntitle:)/)) {
        const { meta, body } = parseFrontmatter(chunk.trim())
        if (body.trim()) items.push({ title: meta.title || body.trim().split('\n')[0].slice(0, 80), category: meta.category, targetTool: meta.tool, tags: (meta.tags ?? '').split(',').map((x) => x.trim()).filter(Boolean), body: body.trim() })
      }
    }
    let n = 0
    for (const it of items.slice(0, 2000)) {
      const ok = PromptInput.safeParse({ title: it.title, category: it.category || 'geral', targetTool: it.targetTool || 'geral', tags: it.tags ?? [], body: it.body, favorite: !!it.favorite })
      if (ok.success) { this.savePrompt(ok.data); n++ }
    }
    return { imported: n, skipped: items.length - n }
  }

  // ---------- Skills Vault ----------
  listSkills(q = '') {
    const s = q.toLowerCase().trim()
    return (this.db.prepare('SELECT * FROM skills ORDER BY active DESC, status, source_repo, name').all() as Row[])
      .map((r) => ({
        id: r.id as string, name: r.name as string, description: r.description as string, sourcePath: r.source_path as string,
        sourceRepo: r.source_repo as string, license: r.license as string, category: r.category as string,
        status: r.status as string, active: !!r.active, version: r.current_version as number, updatedAt: r.updated_at as string
      }))
      .filter((k) => !s || k.name.toLowerCase().includes(s) || k.description.toLowerCase().includes(s) || k.sourceRepo.toLowerCase().includes(s))
  }
  skillBody(id: string, version?: number) {
    const r = (version
      ? this.db.prepare('SELECT * FROM skill_versions WHERE skill_id=? AND version=?').get(id, version)
      : this.db.prepare('SELECT * FROM skill_versions WHERE skill_id=? ORDER BY version DESC LIMIT 1').get(id)) as Row | undefined
    if (!r) throw new Error('Skill não encontrada.')
    const versions = (this.db.prepare('SELECT version, sha256, imported_at FROM skill_versions WHERE skill_id=? ORDER BY version DESC').all(id) as Row[])
      .map((v) => ({ version: v.version as number, sha256: v.sha256 as string, importedAt: v.imported_at as string }))
    return { body: r.body as string, version: r.version as number, sha256: r.sha256 as string, versions }
  }

  /** Procura SKILL.md recursivamente (profundidade e tamanho limitados). Somente leitura. */
  async scanSkillFolder(root: string, maxFiles = 2000) {
    const found: string[] = []
    const walk = async (dir: string, depth: number) => {
      if (depth > 6 || found.length >= maxFiles) return
      let ents
      try { ents = await fsp.readdir(dir, { withFileTypes: true }) } catch { return }
      for (const e of ents) {
        if (e.isSymbolicLink()) continue
        const full = path.join(dir, e.name)
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) await walk(full, depth + 1) }
        else if (e.isFile() && e.name === 'SKILL.md') found.push(full)
      }
    }
    await walk(path.resolve(root), 0)
    return found
  }
  private async findLicense(file: string, root: string) {
    let dir = path.dirname(file)
    const stop = path.dirname(path.resolve(root))
    while (dir.length >= stop.length) {
      for (const n of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'license']) {
        try {
          const head = (await fsp.readFile(path.join(dir, n), 'utf8')).slice(0, 400)
          const id = /MIT License/i.test(head) ? 'MIT' : /Apache License/i.test(head) ? 'Apache-2.0' : /BSD/i.test(head) ? 'BSD' : /GNU GENERAL PUBLIC/i.test(head) ? 'GPL' : /Creative Commons/i.test(head) ? 'CC' : 'outra (ver arquivo)'
          return id
        } catch { /* próximo */ }
      }
      const up = path.dirname(dir)
      if (up === dir) break
      dir = up
    }
    return 'não encontrada'
  }

  /** Importa/atualiza skills como PENDENTES. Nova versão quando o SHA-256 muda; nunca ativa sozinho. */
  async importSkills(root: string) {
    const st = await fsp.stat(root).catch(() => null)
    if (!st?.isDirectory()) throw new Error('Pasta não encontrada.')
    const files = await this.scanSkillFolder(root)
    const res = { found: files.length, created: 0, updated: 0, unchanged: 0, skipped: 0 }
    const rootAbs = path.resolve(root)
    for (const f of files) {
      const s = await fsp.stat(f)
      if (s.size > MAX_SKILL_BYTES) { res.skipped++; continue }
      const text = await fsp.readFile(f, 'utf8')
      const sha = createHash('sha256').update(text).digest('hex')
      const { meta } = parseFrontmatter(text)
      const rel = path.relative(rootAbs, f).split(path.sep)
      const repo = rel.length > 1 ? rel[0] : path.basename(rootAbs)
      const name = (meta.name || path.basename(path.dirname(f))).slice(0, 120)
      const desc = (meta.description || '').slice(0, 1000)
      const cur = this.db.prepare('SELECT * FROM skills WHERE source_path=?').get(f) as Row | undefined
      const t0 = now()
      if (!cur) {
        const id = randomUUID()
        const lic = await this.findLicense(f, rootAbs)
        tx(this.db, () => {
          this.db.prepare(`INSERT INTO skills(id,name,description,source_path,source_repo,license,category,status,active,current_version,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?, 'pendente', 0, 1, ?, ?)`).run(id, name, desc, f, repo, lic, rel.length > 2 ? rel[rel.length - 3] : '', t0, t0)
          this.db.prepare('INSERT INTO skill_versions(id,skill_id,version,sha256,body,imported_at) VALUES (?,?,?,?,?,?)').run(randomUUID(), id, 1, sha, text, t0)
        })
        res.created++
      } else {
        const last = this.db.prepare('SELECT version, sha256 FROM skill_versions WHERE skill_id=? ORDER BY version DESC LIMIT 1').get(cur.id) as Row
        if (last.sha256 === sha) { res.unchanged++; continue }
        tx(this.db, () => {
          this.db.prepare('INSERT INTO skill_versions(id,skill_id,version,sha256,body,imported_at) VALUES (?,?,?,?,?,?)').run(randomUUID(), cur.id, last.version + 1, sha, text, t0)
          // conteúdo mudou: volta para pendente e desativa até nova aprovação
          this.db.prepare("UPDATE skills SET name=?, description=?, current_version=?, status='pendente', active=0, updated_at=? WHERE id=?").run(name, desc, last.version + 1, t0, cur.id)
        })
        res.updated++
      }
    }
    this.store.audit('import', 'skills', null, { root: rootAbs, ...res })
    return res
  }
  setSkillStatus(id: string, status: 'aprovada' | 'rejeitada' | 'pendente', active: boolean) {
    if (active && status !== 'aprovada') throw new Error('Só skills aprovadas podem ser ativadas.')
    const r = this.db.prepare('UPDATE skills SET status=?, active=?, updated_at=? WHERE id=?').run(status, active ? 1 : 0, now(), id)
    if (!r.changes) throw new Error('Skill não encontrada.')
    this.store.audit(active ? 'activate' : status === 'aprovada' ? 'approve' : status, 'skill', id)
  }
  /** Reverte para versão anterior (cria cópia como nova versão, mantém histórico). Fica pendente. */
  revertSkill(id: string, version: number) {
    const v = this.db.prepare('SELECT * FROM skill_versions WHERE skill_id=? AND version=?').get(id, version) as Row | undefined
    if (!v) throw new Error('Versão não encontrada.')
    const last = this.db.prepare('SELECT MAX(version) m FROM skill_versions WHERE skill_id=?').get(id) as Row
    tx(this.db, () => {
      this.db.prepare('INSERT INTO skill_versions(id,skill_id,version,sha256,body,imported_at) VALUES (?,?,?,?,?,?)').run(randomUUID(), id, last.m + 1, v.sha256, v.body, now())
      this.db.prepare("UPDATE skills SET current_version=?, status='pendente', active=0, updated_at=? WHERE id=?").run(last.m + 1, now(), id)
    })
    this.store.audit('revert', 'skill', id, { toVersion: version })
  }

  // ---------- Biblioteca de sons (por referência) ----------
  async indexSounds(root: string) {
    const exts = new Set(['.wav', '.mp3', '.ogg', '.flac', '.m4a', '.aiff'])
    let added = 0, seen = 0
    const rootAbs = path.resolve(root)
    const walk = async (dir: string, depth: number) => {
      if (depth > 5 || seen > 20000) return
      let ents
      try { ents = await fsp.readdir(dir, { withFileTypes: true }) } catch { return }
      for (const e of ents) {
        const full = path.join(dir, e.name)
        if (e.isDirectory() && !SKIP_DIRS.has(e.name)) await walk(full, depth + 1)
        else if (e.isFile() && exts.has(path.extname(e.name).toLowerCase())) {
          seen++
          const st = await fsp.stat(full)
          const lib = path.relative(rootAbs, full).split(path.sep)[0] || path.basename(rootAbs)
          const r = this.db.prepare('INSERT OR IGNORE INTO sound_resources(id,path,library,name,size,created_at) VALUES (?,?,?,?,?,?)')
            .run(randomUUID(), full, path.extname(lib) ? path.basename(rootAbs) : lib, path.parse(e.name).name, st.size, now())
          added += Number(r.changes)
        }
      }
    }
    await walk(rootAbs, 0)
    this.store.audit('index', 'sounds', null, { root: rootAbs, seen, added })
    return { seen, added }
  }
  listSounds(q = '', limit = 200) {
    const s = `%${q.trim()}%`
    return (this.db.prepare('SELECT * FROM sound_resources WHERE name LIKE ? OR library LIKE ? ORDER BY library, name LIMIT ?').all(s, s, Math.min(limit, 1000)) as Row[])
      .map((r) => ({ id: r.id as string, path: r.path as string, library: r.library as string, name: r.name as string, size: r.size as number, license: r.license as string }))
  }
  soundStats() {
    return this.db.prepare('SELECT library, COUNT(*) n, SUM(size) bytes FROM sound_resources GROUP BY library ORDER BY library').all() as { library: string; n: number; bytes: number }[]
  }
}
