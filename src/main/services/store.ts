import { randomUUID, createHash } from 'node:crypto'
import { createReadStream, promises as fsp } from 'node:fs'
import path from 'node:path'
import type { DB } from '../db/database'
import { tx } from '../db/database'
import {
  ProjectInput, ProjectUpdate, ProfileInput, ProfileManualInput, ProfileUpdate, EpisodeInput, EpisodeUpdate,
  AssetInput, SettingsInput, DEFAULT_SETTINGS, parsePartial,
  type Project, type Profile, type Episode, type Asset, type SearchHit, type AuditEntry, type Settings, type EpisodeHistory
} from '../../shared/contracts'
import { parsePlatformUrl } from '../../shared/urls'

const now = () => new Date().toISOString()
type Row = Record<string, any>

const PROJECT_SETTING_KEYS = ['platforms', 'keywords', 'countries', 'formats', 'audience', 'goals', 'frequency', 'exclusions', 'notes'] as const

function toProject(r: Row): Project {
  const s = JSON.parse(r.settings || '{}')
  return {
    id: r.id, name: r.name, language: r.language, niche: r.niche, style: r.style, archived: !!r.archived,
    platforms: s.platforms ?? [], keywords: s.keywords ?? [], countries: s.countries ?? [], formats: s.formats ?? [],
    audience: s.audience ?? '', goals: s.goals ?? '', frequency: s.frequency ?? '', exclusions: s.exclusions ?? [],
    notes: s.notes ?? '', createdAt: r.created_at, updatedAt: r.updated_at
  }
}
const toProfile = (r: Row): Profile => ({
  id: r.id, projectId: r.project_id, platform: r.platform, kind: r.kind, idType: r.id_type, externalId: r.external_id,
  url: r.url, ownership: r.ownership, displayName: r.display_name, language: r.language, notes: r.notes,
  needsResolution: !!r.needs_resolution, source: r.source, createdAt: r.created_at
})
const toEpisode = (r: Row): Episode => ({
  id: r.id, projectId: r.project_id, title: r.title, status: r.status, version: r.version, summary: r.summary,
  dueDate: r.due_date, hours: r.hours, cost: r.cost, checklist: JSON.parse(r.checklist || '[]'),
  createdAt: r.created_at, updatedAt: r.updated_at
})
const toAsset = (r: Row): Asset => ({
  id: r.id, episodeId: r.episode_id, path: r.path, role: r.role, sha256: r.sha256, size: r.size, mime: r.mime,
  origin: r.origin, rights: r.rights, missing: !!r.missing, createdAt: r.created_at
})

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.webm': 'video/webm',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.srt': 'application/x-subrip', '.vtt': 'text/vtt',
  '.txt': 'text/plain', '.md': 'text/markdown', '.json': 'application/json', '.blend': 'application/x-blender'
}

export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    createReadStream(file).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')))
  })
}

export class Store {
  /** chamado após cada mutação relevante (ex.: agendar backup com debounce) */
  onChange: () => void = () => {}
  constructor(private db: DB) {}

  audit(action: string, entityType: string, entityId: string | null, details: object = {}, actor = 'usuario') {
    this.db.prepare('INSERT INTO audit_log(at, actor, action, entity_type, entity_id, details) VALUES (?,?,?,?,?,?)')
      .run(now(), actor, action, entityType, entityId, JSON.stringify(details))
    if (actor !== "sistema") this.changed()
  }
  private changed() { try { this.onChange() } catch { /* nunca quebrar a transação */ } }

  // ---------- Projetos ----------
  listProjects(includeArchived = false): Project[] {
    const rows = this.db.prepare(`SELECT * FROM projects ${includeArchived ? '' : 'WHERE archived=0'} ORDER BY created_at, name`).all() as Row[]
    return rows.map(toProject)
  }
  getProject(id: string): Project | null {
    const r = this.db.prepare('SELECT * FROM projects WHERE id=?').get(id) as Row | undefined
    return r ? toProject(r) : null
  }
  createProject(input: unknown): Project {
    const p = ProjectInput.parse(input)
    const id = randomUUID(), t = now()
    const settings = Object.fromEntries(PROJECT_SETTING_KEYS.map((k) => [k, (p as any)[k]]))
    tx(this.db, () => {
      if (this.db.prepare('SELECT 1 FROM projects WHERE name=? COLLATE NOCASE').get(p.name)) throw new Error(`Já existe um projeto chamado "${p.name}".`)
      this.db.prepare('INSERT INTO projects(id,name,language,niche,style,settings,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(id, p.name, p.language, p.niche, p.style, JSON.stringify(settings), t, t)
      this.audit('create', 'project', id, { name: p.name })
    })
    this.changed()
    return this.getProject(id)!
  }
  updateProject(input: unknown): Project {
    const u = parsePartial(ProjectUpdate, input)
    const cur = this.getProject(u.id)
    if (!cur) throw new Error('Projeto não encontrado.')
    const next = { ...cur, ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined)) } as Project
    const settings = Object.fromEntries(PROJECT_SETTING_KEYS.map((k) => [k, (next as any)[k]]))
    tx(this.db, () => {
      if (u.name && this.db.prepare('SELECT 1 FROM projects WHERE name=? COLLATE NOCASE AND id<>?').get(u.name, u.id)) throw new Error(`Já existe um projeto chamado "${u.name}".`)
      this.db.prepare('UPDATE projects SET name=?, language=?, niche=?, style=?, settings=?, updated_at=? WHERE id=?')
        .run(next.name, next.language, next.niche, next.style, JSON.stringify(settings), now(), u.id)
      this.audit('update', 'project', u.id, { fields: Object.keys(u).filter((k) => k !== 'id') })
    })
    this.changed()
    return this.getProject(u.id)!
  }
  setProjectArchived(id: string, archived: boolean) {
    const r = this.db.prepare('UPDATE projects SET archived=?, updated_at=? WHERE id=?').run(archived ? 1 : 0, now(), id)
    if (!r.changes) throw new Error('Projeto não encontrado.')
    this.audit(archived ? 'archive' : 'unarchive', 'project', id); this.changed()
  }
  deleteProject(id: string, confirmName: string) {
    const p = this.getProject(id)
    if (!p) throw new Error('Projeto não encontrado.')
    if (confirmName !== p.name) throw new Error('Confirmação incorreta: digite o nome exato do projeto.')
    tx(this.db, () => {
      this.db.prepare('DELETE FROM projects WHERE id=?').run(id)
      this.audit('delete', 'project', id, { name: p.name })
    })
    this.changed()
  }

  // ---------- Perfis / concorrentes ----------
  listProfiles(projectId?: string): Profile[] {
    const rows = (projectId
      ? this.db.prepare('SELECT * FROM profiles WHERE project_id=? ORDER BY ownership, platform, created_at').all(projectId)
      : this.db.prepare('SELECT * FROM profiles ORDER BY project_id, ownership, platform').all()) as Row[]
    return rows.map(toProfile)
  }
  private insertProfile(projectId: string, f: { platform: string; kind: string; idType: string; externalId: string; url: string; needsResolution: boolean; source: 'url' | 'manual' }, extra: { ownership: string; displayName: string; language: string; notes: string }): Profile {
    const proj = this.getProject(projectId)
    if (!proj) throw new Error('Projeto não encontrado.')
    if (!proj.platforms.includes(f.platform as any))
      throw new Error(`A plataforma ${f.platform} não está habilitada no projeto ${proj.name}. Ative-a nas configurações do projeto primeiro.`)
    const dup = this.db.prepare('SELECT id FROM profiles WHERE project_id=? AND platform=? AND kind=? AND external_id=?').get(projectId, f.platform, f.kind, f.externalId)
    if (dup) throw new Error('Este perfil/link já está cadastrado neste projeto.')
    const id = randomUUID(), t = now()
    tx(this.db, () => {
      this.db.prepare(`INSERT INTO profiles(id,project_id,platform,kind,id_type,external_id,url,ownership,display_name,language,notes,needs_resolution,source,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, projectId, f.platform, f.kind, f.idType, f.externalId, f.url, extra.ownership, extra.displayName, extra.language || proj.language, extra.notes, f.needsResolution ? 1 : 0, f.source, t, t)
      this.audit('create', 'profile', id, { platform: f.platform, externalId: f.externalId, ownership: extra.ownership })
    })
    this.changed()
    return toProfile(this.db.prepare('SELECT * FROM profiles WHERE id=?').get(id) as Row)
  }
  addProfileByUrl(input: unknown): Profile {
    const p = ProfileInput.parse(input)
    const r = parsePlatformUrl(p.url)
    if (!r.ok) throw new Error(r.error)
    const v = r.value
    return this.insertProfile(p.projectId, { platform: v.platform, kind: v.kind, idType: v.idType, externalId: v.externalId, url: v.normalizedUrl, needsResolution: v.needsResolution, source: 'url' }, p)
  }
  addProfileManual(input: unknown): Profile {
    const p = ProfileManualInput.parse(input)
    const handle = p.handle.replace(/^@/, '').toLowerCase()
    if (!/^[\w.\-]{1,100}$/.test(handle)) throw new Error('Identificador inválido (use letras, números, ponto, hífen ou _).')
    return this.insertProfile(p.projectId, { platform: p.platform, kind: 'channel', idType: 'manual', externalId: '@' + handle, url: '', needsResolution: true, source: 'manual' }, p)
  }
  updateProfile(input: unknown): Profile {
    const u = ProfileUpdate.parse(input)
    const cur = this.db.prepare('SELECT * FROM profiles WHERE id=?').get(u.id) as Row | undefined
    if (!cur) throw new Error('Perfil não encontrado.')
    this.db.prepare('UPDATE profiles SET ownership=?, display_name=?, language=?, notes=?, updated_at=? WHERE id=?')
      .run(u.ownership ?? cur.ownership, u.displayName ?? cur.display_name, u.language ?? cur.language, u.notes ?? cur.notes, now(), u.id)
    this.audit('update', 'profile', u.id); this.changed()
    return toProfile(this.db.prepare('SELECT * FROM profiles WHERE id=?').get(u.id) as Row)
  }
  deleteProfile(id: string) {
    const r = this.db.prepare('DELETE FROM profiles WHERE id=?').run(id)
    if (!r.changes) throw new Error('Perfil não encontrado.')
    this.audit('delete', 'profile', id); this.changed()
  }

  // ---------- Episódios ----------
  listEpisodes(projectId?: string): Episode[] {
    const rows = (projectId
      ? this.db.prepare('SELECT * FROM episodes WHERE project_id=? ORDER BY updated_at DESC').all(projectId)
      : this.db.prepare('SELECT * FROM episodes ORDER BY updated_at DESC').all()) as Row[]
    return rows.map(toEpisode)
  }
  getEpisode(id: string): Episode | null {
    const r = this.db.prepare('SELECT * FROM episodes WHERE id=?').get(id) as Row | undefined
    return r ? toEpisode(r) : null
  }
  createEpisode(input: unknown): Episode {
    const e = EpisodeInput.parse(input)
    if (!this.getProject(e.projectId)) throw new Error('Projeto não encontrado.')
    const id = randomUUID(), t = now()
    const checklist = JSON.stringify([
      { text: 'Roteiro revisado', done: false }, { text: 'Direitos de música/imagens conferidos', done: false },
      { text: 'Legendas (SRT)', done: false }, { text: 'Thumbnail', done: false }, { text: 'Título, descrição e tags', done: false }
    ])
    tx(this.db, () => {
      this.db.prepare('INSERT INTO episodes(id,project_id,title,status,summary,due_date,hours,cost,checklist,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, e.projectId, e.title, e.status, e.summary, e.dueDate, e.hours, e.cost, checklist, t, t)
      this.db.prepare('INSERT INTO episode_history(episode_id, at, field, old_value, new_value) VALUES (?,?,?,?,?)').run(id, t, 'criado', null, e.status)
      this.audit('create', 'episode', id, { title: e.title })
    })
    this.changed()
    return this.getEpisode(id)!
  }
  updateEpisode(input: unknown): Episode {
    const u = parsePartial(EpisodeUpdate, input)
    const cur = this.getEpisode(u.id)
    if (!cur) throw new Error('Episódio não encontrado.')
    const t = now()
    const fields: [keyof Episode, string][] = [['title', 'title'], ['status', 'status'], ['summary', 'summary'], ['dueDate', 'due_date'], ['hours', 'hours'], ['cost', 'cost']]
    tx(this.db, () => {
      const hist = this.db.prepare('INSERT INTO episode_history(episode_id, at, field, old_value, new_value) VALUES (?,?,?,?,?)')
      let contentChanged = false
      for (const [k, col] of fields) {
        const nv = (u as any)[k]
        if (nv === undefined || nv === (cur as any)[k]) continue
        this.db.prepare(`UPDATE episodes SET ${col}=? WHERE id=?`).run(nv, u.id)
        hist.run(u.id, t, k, (cur as any)[k] == null ? null : String((cur as any)[k]), nv == null ? null : String(nv))
        if (k === 'title' || k === 'summary') contentChanged = true
      }
      if (u.checklist) this.db.prepare('UPDATE episodes SET checklist=? WHERE id=?').run(JSON.stringify(u.checklist), u.id)
      // versão sobe quando o conteúdo (título/resumo) muda; status apenas registra histórico
      this.db.prepare(`UPDATE episodes SET updated_at=?, version=version+? WHERE id=?`).run(t, contentChanged ? 1 : 0, u.id)
      this.audit('update', 'episode', u.id, { fields: Object.keys(u).filter((k) => k !== 'id') })
    })
    this.changed()
    return this.getEpisode(u.id)!
  }
  episodeHistory(id: string): EpisodeHistory[] {
    return (this.db.prepare('SELECT at, field, old_value, new_value FROM episode_history WHERE episode_id=? ORDER BY id DESC LIMIT 200').all(id) as Row[])
      .map((r) => ({ at: r.at, field: r.field, oldValue: r.old_value, newValue: r.new_value }))
  }
  deleteEpisode(id: string) {
    const r = this.db.prepare('DELETE FROM episodes WHERE id=?').run(id)
    if (!r.changes) throw new Error('Episódio não encontrado.')
    this.audit('delete', 'episode', id); this.changed()
  }

  // ---------- Arquivos (referência por caminho + hash, sem copiar) ----------
  listAssets(episodeId: string): Asset[] {
    return (this.db.prepare('SELECT * FROM assets WHERE episode_id=? ORDER BY created_at').all(episodeId) as Row[]).map(toAsset)
  }
  async addAsset(input: unknown): Promise<Asset> {
    const a = AssetInput.parse(input)
    if (!path.isAbsolute(a.path)) throw new Error('Informe um caminho absoluto.')
    const full = path.resolve(a.path)
    if (!this.getEpisode(a.episodeId)) throw new Error('Episódio não encontrado.')
    const st = await fsp.stat(full).catch(() => null)
    if (!st || !st.isFile()) throw new Error('Arquivo não encontrado ou não é um arquivo.')
    if (this.db.prepare('SELECT 1 FROM assets WHERE episode_id=? AND path=?').get(a.episodeId, full)) throw new Error('Este arquivo já está vinculado ao episódio.')
    const sha = await sha256File(full)
    const id = randomUUID()
    tx(this.db, () => {
      this.db.prepare('INSERT INTO assets(id,episode_id,path,role,sha256,size,mime,origin,rights,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(id, a.episodeId, full, a.role, sha, st.size, MIME[path.extname(full).toLowerCase()] ?? 'application/octet-stream', a.origin, a.rights, now())
      this.audit('link', 'asset', id, { path: full, size: st.size })
    })
    this.changed()
    return toAsset(this.db.prepare('SELECT * FROM assets WHERE id=?').get(id) as Row)
  }
  /** Reverifica se arquivos ainda existem e se o hash mudou. Não altera o arquivo original. */
  async verifyAssets(episodeId: string): Promise<{ id: string; status: 'ok' | 'missing' | 'changed' }[]> {
    const out: { id: string; status: 'ok' | 'missing' | 'changed' }[] = []
    for (const a of this.listAssets(episodeId)) {
      const st = await fsp.stat(a.path).catch(() => null)
      if (!st) { out.push({ id: a.id, status: 'missing' }); this.db.prepare('UPDATE assets SET missing=1 WHERE id=?').run(a.id); continue }
      const sha = st.size === a.size ? await sha256File(a.path) : null
      const status = sha === a.sha256 ? 'ok' : 'changed'
      this.db.prepare('UPDATE assets SET missing=0 WHERE id=?').run(a.id)
      out.push({ id: a.id, status })
    }
    return out
  }
  unlinkAsset(id: string) {
    const r = this.db.prepare('DELETE FROM assets WHERE id=?').run(id)
    if (!r.changes) throw new Error('Arquivo não encontrado.')
    this.audit('unlink', 'asset', id, { note: 'apenas o vínculo foi removido; o arquivo original não foi tocado' }); this.changed()
  }

  // ---------- Busca ----------
  search(q: string, limit = 30): SearchHit[] {
    const terms = (q ?? '').normalize('NFC').match(/[\p{L}\p{N}_@.\-]+/gu)?.slice(0, 8) ?? []
    if (!terms.length) return []
    const match = terms.map((t) => `"${t.replace(/"/g, '')}"*`).join(' ')
    return (this.db.prepare(`SELECT entity_type, entity_id, project_id, title, snippet(search_index, 4, '[', ']', '…', 12) AS snip
      FROM search_index WHERE search_index MATCH ? ORDER BY rank LIMIT ?`).all(match, Math.min(limit, 100)) as Row[])
      .map((r) => ({ entityType: r.entity_type, entityId: r.entity_id, projectId: r.project_id, title: r.title, snippet: r.snip }))
  }

  // ---------- Configurações ----------
  getSettings(): Settings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Row[]
    const s: any = { ...DEFAULT_SETTINGS }
    for (const r of rows) if (r.key in s) s[r.key] = JSON.parse(r.value)
    return s
  }
  updateSettings(input: unknown): Settings {
    const s = SettingsInput.parse(input)
    if (s.timezone) { try { new Intl.DateTimeFormat('pt-BR', { timeZone: s.timezone }) } catch { throw new Error('Fuso horário inválido.') } }
    tx(this.db, () => {
      const st = this.db.prepare('INSERT INTO settings(key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at')
      for (const [k, v] of Object.entries(s)) if (v !== undefined) st.run(k, JSON.stringify(v), now())
      this.audit('update', 'settings', null, { keys: Object.keys(s) })
    })
    return this.getSettings()
  }

  // ---------- Auditoria / estatísticas ----------
  listAudit(limit = 200): AuditEntry[] {
    return (this.db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(Math.min(limit, 1000)) as Row[])
      .map((r) => ({ id: r.id, at: r.at, actor: r.actor, action: r.action, entityType: r.entity_type, entityId: r.entity_id, details: r.details }))
  }
  dashboard() {
    const projects = this.listProjects()
    return projects.map((p) => {
      const profiles = this.db.prepare(`SELECT ownership, platform, COUNT(*) n FROM profiles WHERE project_id=? GROUP BY ownership, platform`).all(p.id) as Row[]
      const statuses = this.db.prepare(`SELECT status, COUNT(*) n FROM episodes WHERE project_id=? GROUP BY status`).all(p.id) as Row[]
      const next = this.db.prepare(`SELECT id, title, due_date FROM episodes WHERE project_id=? AND due_date IS NOT NULL AND status NOT IN ('publicado','arquivado') ORDER BY due_date LIMIT 3`).all(p.id) as Row[]
      return {
        project: p,
        profiles: profiles.map((r) => ({ ownership: r.ownership as string, platform: r.platform as string, count: r.n as number })),
        episodesByStatus: Object.fromEntries(statuses.map((r) => [r.status, r.n])) as Record<string, number>,
        upcoming: next.map((r) => ({ id: r.id as string, title: r.title as string, dueDate: r.due_date as string }))
      }
    })
  }
}
