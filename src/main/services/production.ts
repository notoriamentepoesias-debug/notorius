import { randomUUID } from 'node:crypto'
import type { DB } from '../db/database'
import { tx } from '../db/database'
import type { Store } from './store'
import {
  IdeaInput, IdeaUpdate, CharacterInput, CharacterUpdate, ContinuityInput, ScriptInput, MetadataInput,
  normTitle, similarity, ideaPriority, scriptStats, checkMetadata, DEFAULT_LIMITS
} from '../../shared/production'
import { parsePartial } from '../../shared/contracts'

const now = () => new Date().toISOString()
type Row = Record<string, any>
const J = (s: string) => JSON.parse(s || '[]')

const toIdea = (r: Row) => ({
  id: r.id as string, projectId: r.project_id as string, title: r.title as string, description: r.description as string,
  impact: r.impact as number, effort: r.effort as number, confidence: r.confidence as number,
  priority: ideaPriority(r as any), hypothesis: r.hypothesis as string, result: r.result as string,
  status: r.status as string, episodeId: r.episode_id as string | null, createdAt: r.created_at as string, updatedAt: r.updated_at as string
})
const toChar = (r: Row) => ({
  id: r.id as string, projectId: r.project_id as string, name: r.name as string, role: r.role as string, description: r.description as string,
  visual: r.visual as string, voice: r.voice as string, notes: r.notes as string, updatedAt: r.updated_at as string
})
const toScript = (r: Row) => {
  const scenes = J(r.scenes)
  return {
    id: r.id as string, episodeId: r.episode_id as string, version: r.version as number, language: r.language as string,
    hooks: J(r.hooks) as string[], body: r.body as string, targetSeconds: r.target_seconds as number | null,
    wordsPerMinute: r.words_per_minute as number, status: r.status as string, unverified: r.unverified as string,
    scenes, createdAt: r.created_at as string, stats: scriptStats(r.body, r.words_per_minute, scenes)
  }
}
const toMeta = (r: Row) => {
  const m = {
    id: r.id as string, episodeId: r.episode_id as string, platform: r.platform, version: r.version as number, variant: r.variant as string,
    title: r.title as string, description: r.description as string, tags: J(r.tags) as string[], hashtags: J(r.hashtags) as string[],
    rationale: r.rationale as string, selected: !!r.selected, createdAt: r.created_at as string
  }
  return { ...m, checks: checkMetadata(m) }
}
export type Idea = ReturnType<typeof toIdea>
export type Character = ReturnType<typeof toChar>
export type Script = ReturnType<typeof toScript>
export type Metadata = ReturnType<typeof toMeta>

export class Production {
  constructor(private db: DB, private store: Store) {}

  // ---------- Ideias ----------
  listIdeas(projectId?: string) {
    const rows = (projectId ? this.db.prepare('SELECT * FROM ideas WHERE project_id=?').all(projectId) : this.db.prepare('SELECT * FROM ideas').all()) as Row[]
    return rows.map(toIdea).sort((a, b) => b.priority - a.priority || b.updatedAt.localeCompare(a.updatedAt))
  }
  /** Ideias parecidas no mesmo projeto (Jaccard de palavras ≥ 0,5). */
  similarIdeas(projectId: string, title: string, excludeId?: string) {
    return this.listIdeas(projectId).filter((i) => i.id !== excludeId).map((i) => ({ idea: i, score: similarity(i.title, title) }))
      .filter((x) => x.score >= 0.5).sort((a, b) => b.score - a.score).slice(0, 5)
  }
  createIdea(input: unknown, allowDuplicate = false) {
    const i = IdeaInput.parse(input)
    if (!this.store.getProject(i.projectId)) throw new Error('Projeto não encontrado.')
    const norm = normTitle(i.title)
    if (!allowDuplicate) {
      const exact = this.db.prepare('SELECT title FROM ideas WHERE project_id=? AND norm_title=?').get(i.projectId, norm) as Row | undefined
      if (exact) throw new Error(`Já existe uma ideia igual: "${exact.title}".`)
    }
    const id = randomUUID(), t = now()
    tx(this.db, () => {
      this.db.prepare(`INSERT INTO ideas(id,project_id,title,description,impact,effort,confidence,hypothesis,result,status,norm_title,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, i.projectId, i.title, i.description, i.impact, i.effort, i.confidence, i.hypothesis, i.result, i.status, norm, t, t)
      this.store.audit('create', 'idea', id, { title: i.title })
    })
    return toIdea(this.db.prepare('SELECT * FROM ideas WHERE id=?').get(id) as Row)
  }
  updateIdea(input: unknown) {
    const u = parsePartial(IdeaUpdate, input)
    const cur = this.db.prepare('SELECT * FROM ideas WHERE id=?').get(u.id) as Row | undefined
    if (!cur) throw new Error('Ideia não encontrada.')
    const n = { ...toIdea(cur), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined)) }
    this.db.prepare(`UPDATE ideas SET title=?,description=?,impact=?,effort=?,confidence=?,hypothesis=?,result=?,status=?,norm_title=?,updated_at=? WHERE id=?`)
      .run(n.title, n.description, n.impact, n.effort, n.confidence, n.hypothesis, n.result, n.status, normTitle(n.title), now(), u.id)
    this.store.audit('update', 'idea', u.id)
    return toIdea(this.db.prepare('SELECT * FROM ideas WHERE id=?').get(u.id) as Row)
  }
  /** Converte ideia em episódio (status ideia) e registra o vínculo; idempotente. */
  convertIdea(id: string) {
    const cur = this.db.prepare('SELECT * FROM ideas WHERE id=?').get(id) as Row | undefined
    if (!cur) throw new Error('Ideia não encontrada.')
    if (cur.episode_id && this.store.getEpisode(cur.episode_id)) return this.store.getEpisode(cur.episode_id)!
    const summary = [cur.description, cur.hypothesis && `Hipótese: ${cur.hypothesis}`].filter(Boolean).join('\n\n')
    const ep = this.store.createEpisode({ projectId: cur.project_id, title: cur.title, summary })
    this.db.prepare("UPDATE ideas SET episode_id=?, status='convertida', updated_at=? WHERE id=?").run(ep.id, now(), id)
    this.store.audit('convert', 'idea', id, { episodeId: ep.id })
    return ep
  }
  deleteIdea(id: string) {
    if (!this.db.prepare('DELETE FROM ideas WHERE id=?').run(id).changes) throw new Error('Ideia não encontrada.')
    this.store.audit('delete', 'idea', id)
  }

  // ---------- Bíblia: personagens e continuidade ----------
  listCharacters(projectId: string) {
    return (this.db.prepare('SELECT * FROM characters WHERE project_id=? ORDER BY name').all(projectId) as Row[]).map(toChar)
  }
  saveCharacter(input: unknown) {
    const raw = input as any
    if (raw?.id) {
      const u = parsePartial(CharacterUpdate, raw)
      const cur = this.db.prepare('SELECT * FROM characters WHERE id=?').get(u.id) as Row | undefined
      if (!cur) throw new Error('Personagem não encontrado.')
      const n = { ...toChar(cur), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined)) }
      try {
        this.db.prepare('UPDATE characters SET name=?,role=?,description=?,visual=?,voice=?,notes=?,updated_at=? WHERE id=?')
          .run(n.name, n.role, n.description, n.visual, n.voice, n.notes, now(), u.id)
      } catch { throw new Error('Já existe um personagem com esse nome neste projeto.') }
      this.store.audit('update', 'character', u.id)
      return toChar(this.db.prepare('SELECT * FROM characters WHERE id=?').get(u.id) as Row)
    }
    const c = CharacterInput.parse(raw)
    const id = randomUUID(), t = now()
    try {
      this.db.prepare('INSERT INTO characters(id,project_id,name,role,description,visual,voice,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(id, c.projectId, c.name, c.role, c.description, c.visual, c.voice, c.notes, t, t)
    } catch { throw new Error('Já existe um personagem com esse nome neste projeto.') }
    this.store.audit('create', 'character', id, { name: c.name })
    return toChar(this.db.prepare('SELECT * FROM characters WHERE id=?').get(id) as Row)
  }
  deleteCharacter(id: string) {
    if (!this.db.prepare('DELETE FROM characters WHERE id=?').run(id).changes) throw new Error('Personagem não encontrado.')
    this.store.audit('delete', 'character', id)
  }
  listContinuity(projectId: string) {
    return (this.db.prepare(`SELECT c.*, e.title AS ep_title FROM continuity_notes c LEFT JOIN episodes e ON e.id=c.episode_id
      WHERE c.project_id=? ORDER BY c.created_at DESC LIMIT 500`).all(projectId) as Row[])
      .map((r) => ({ id: r.id as string, kind: r.kind as string, text: r.text as string, episodeId: r.episode_id as string | null, episodeTitle: r.ep_title as string | null, createdAt: r.created_at as string }))
  }
  addContinuity(input: unknown) {
    const c = ContinuityInput.parse(input)
    const id = randomUUID()
    this.db.prepare('INSERT INTO continuity_notes(id,project_id,episode_id,kind,text,created_at) VALUES (?,?,?,?,?,?)').run(id, c.projectId, c.episodeId, c.kind, c.text, now())
    this.store.audit('create', 'continuity', id)
    return id
  }
  deleteContinuity(id: string) { this.db.prepare('DELETE FROM continuity_notes WHERE id=?').run(id); this.store.audit('delete', 'continuity', id) }
  /** Detector simples de repetição: títulos de episódios/ideias do projeto parecidos com o texto. */
  repetitionCheck(projectId: string, title: string) {
    const eps = this.store.listEpisodes(projectId).map((e) => ({ kind: 'episódio', id: e.id, title: e.title }))
    const ideas = this.listIdeas(projectId).map((i) => ({ kind: 'ideia', id: i.id, title: i.title }))
    return [...eps, ...ideas].map((x) => ({ ...x, score: similarity(x.title, title) })).filter((x) => x.score >= 0.4 && normTitle(x.title) !== normTitle(title))
      .sort((a, b) => b.score - a.score).slice(0, 8)
  }

  // ---------- Roteiros (cada salvamento = nova versão) ----------
  listScripts(episodeId: string) {
    return (this.db.prepare('SELECT * FROM scripts WHERE episode_id=? ORDER BY version DESC').all(episodeId) as Row[]).map(toScript)
  }
  saveScript(input: unknown) {
    const s = ScriptInput.parse(input)
    if (!this.store.getEpisode(s.episodeId)) throw new Error('Episódio não encontrado.')
    const last = this.db.prepare('SELECT * FROM scripts WHERE episode_id=? ORDER BY version DESC LIMIT 1').get(s.episodeId) as Row | undefined
    if (last && last.body === s.body && last.hooks === JSON.stringify(s.hooks) && last.scenes === JSON.stringify(s.scenes) &&
      last.status === s.status && last.unverified === s.unverified && last.target_seconds === s.targetSeconds && last.words_per_minute === s.wordsPerMinute)
      return toScript(last) // nada mudou: não cria versão vazia
    const id = randomUUID(), v = (last?.version ?? 0) + 1
    tx(this.db, () => {
      this.db.prepare(`INSERT INTO scripts(id,episode_id,version,language,hooks,body,target_seconds,words_per_minute,status,unverified,scenes,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, s.episodeId, v, s.language, JSON.stringify(s.hooks), s.body, s.targetSeconds, s.wordsPerMinute, s.status, s.unverified, JSON.stringify(s.scenes), now())
      this.store.audit('version', 'script', id, { episodeId: s.episodeId, version: v })
    })
    return toScript(this.db.prepare('SELECT * FROM scripts WHERE id=?').get(id) as Row)
  }
  /** Exporta roteiro como Markdown legível (para Claude Code/edição externa). */
  scriptMarkdown(scriptId: string) {
    const r = this.db.prepare('SELECT s.*, e.title FROM scripts s JOIN episodes e ON e.id=s.episode_id WHERE s.id=?').get(scriptId) as Row | undefined
    if (!r) throw new Error('Roteiro não encontrado.')
    const s = toScript(r)
    const lines = [`# ${r.title} (roteiro v${s.version})`, '', `Idioma: ${s.language} · ${s.stats.words} palavras · ~${s.stats.estimatedSeconds}s de narração a ${s.wordsPerMinute} ppm · status: ${s.status}`, '']
    if (s.hooks.length) lines.push('## Ganchos alternativos', ...s.hooks.map((h, i) => `${i + 1}. ${h}`), '')
    lines.push('## Texto', s.body, '')
    if (s.scenes.length) {
      lines.push('## Cenas')
      s.scenes.forEach((c: any, i: number) => lines.push(`### Cena ${i + 1} (${c.seconds}s)`, `- Visual: ${c.visual}`, `- Narração: ${c.narration}`, c.prompt ? `- Prompt (${c.tool || 'geral'}): ${c.prompt}` : '', ''))
    }
    if (s.unverified) lines.push('## Não verificado', s.unverified)
    return lines.filter((l) => l !== undefined).join('\n')
  }

  // ---------- Metadados ----------
  listMetadata(episodeId: string) {
    return (this.db.prepare('SELECT * FROM metadata_versions WHERE episode_id=? ORDER BY platform, variant, version DESC').all(episodeId) as Row[]).map(toMeta)
  }
  saveMetadata(input: unknown) {
    const m = MetadataInput.parse(input)
    if (!this.store.getEpisode(m.episodeId)) throw new Error('Episódio não encontrado.')
    const last = this.db.prepare('SELECT MAX(version) v FROM metadata_versions WHERE episode_id=? AND platform=? AND variant=?').get(m.episodeId, m.platform, m.variant) as Row
    const id = randomUUID()
    const clean = (a: string[]) => [...new Set(a.map((x) => x.trim()).filter(Boolean))]
    const hashtags = clean(m.hashtags).map((h) => (h.startsWith('#') ? h : '#' + h).replace(/\s+/g, ''))
    this.db.prepare(`INSERT INTO metadata_versions(id,episode_id,platform,version,variant,title,description,tags,hashtags,rationale,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, m.episodeId, m.platform, (last.v ?? 0) + 1, m.variant, m.title, m.description, JSON.stringify(clean(m.tags)), JSON.stringify(hashtags), m.rationale, now())
    this.store.audit('version', 'metadata', id, { platform: m.platform, variant: m.variant })
    return toMeta(this.db.prepare('SELECT * FROM metadata_versions WHERE id=?').get(id) as Row)
  }
  selectMetadata(id: string) {
    const r = this.db.prepare('SELECT * FROM metadata_versions WHERE id=?').get(id) as Row | undefined
    if (!r) throw new Error('Versão não encontrada.')
    tx(this.db, () => {
      this.db.prepare('UPDATE metadata_versions SET selected=0 WHERE episode_id=? AND platform=?').run(r.episode_id, r.platform)
      this.db.prepare('UPDATE metadata_versions SET selected=1 WHERE id=?').run(id)
    })
    this.store.audit('select', 'metadata', id)
  }
  selectedMetadata(episodeId: string, platform: string) {
    const r = (this.db.prepare('SELECT * FROM metadata_versions WHERE episode_id=? AND platform=? AND selected=1').get(episodeId, platform)
      ?? this.db.prepare('SELECT * FROM metadata_versions WHERE episode_id=? AND platform=? ORDER BY created_at DESC LIMIT 1').get(episodeId, platform)) as Row | undefined
    return r ? toMeta(r) : null
  }
  limits() { return DEFAULT_LIMITS }
}
