import { randomUUID, createHash } from 'node:crypto'
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { DB } from '../db/database'
import type { Store } from './store'
import { sha256File } from './store'
import type { Production } from './production'
import { PLATFORMS, PLATFORM_LABEL } from '../../shared/contracts'

const now = () => new Date().toISOString()
type Row = Record<string, any>
const safe = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'x'

/** Converte "AAAA-MM-DDTHH:mm" no fuso informado para UTC ISO (sem dependências). */
export function localToUtc(local: string, timeZone: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local)
  if (!m) throw new Error('Data/hora inválida (use AAAA-MM-DDTHH:mm).')
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  const offsetAt = (ts: number) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ts)).map((p) => [p.type, p.value]))
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - ts
  }
  let ts = asUtc - offsetAt(asUtc)
  ts = asUtc - offsetAt(ts) // segunda passada corrige transições de horário de verão
  return new Date(ts).toISOString()
}
export function utcToLocal(utc: string, timeZone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(utc)).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

const PubInput = z.object({
  episodeId: z.string().uuid(), profileId: z.string().uuid().nullable().default(null), platform: z.enum(PLATFORMS),
  local: z.string(), timezone: z.string().min(1).max(60), notes: z.string().max(2000).default('')
})
export const PUB_STATUS = ['planejada', 'pacote_pronto', 'publicada_manual', 'cancelada'] as const

export class Publishing {
  constructor(private db: () => DB, private store: () => Store, private prod: () => Production, public workspace: string) {}

  private toPub(r: Row) {
    return {
      id: r.id as string, episodeId: r.episode_id as string, episodeTitle: r.ep_title as string, projectId: r.project_id as string, projectName: r.project_name as string,
      profileId: r.profile_id as string | null, platform: r.platform as (typeof PLATFORMS)[number], scheduledUtc: r.scheduled_utc as string, timezone: r.timezone as string,
      local: utcToLocal(r.scheduled_utc, r.timezone), status: r.status as (typeof PUB_STATUS)[number], mode: r.mode as string, packagePath: r.package_path as string | null,
      notes: r.notes as string, externalId: r.external_id as string | null, lastError: r.last_error as string | null
    }
  }
  list(fromUtc?: string, toUtc?: string) {
    const rows = this.db().prepare(`SELECT p.*, e.title ep_title, e.project_id, pr.name project_name FROM publications p
      JOIN episodes e ON e.id=p.episode_id JOIN projects pr ON pr.id=e.project_id
      WHERE (? IS NULL OR p.scheduled_utc >= ?) AND (? IS NULL OR p.scheduled_utc < ?) ORDER BY p.scheduled_utc`).all(fromUtc ?? null, fromUtc ?? null, toUtc ?? null, toUtc ?? null) as Row[]
    return rows.map((r) => this.toPub(r))
  }
  get(id: string) {
    const r = this.db().prepare(`SELECT p.*, e.title ep_title, e.project_id, pr.name project_name FROM publications p
      JOIN episodes e ON e.id=p.episode_id JOIN projects pr ON pr.id=e.project_id WHERE p.id=?`).get(id) as Row | undefined
    if (!r) throw new Error('Publicação não encontrada.')
    return this.toPub(r)
  }
  /** Agenda (planejamento local). Chave de idempotência evita duplicar o mesmo episódio/perfil/horário. */
  schedule(input: unknown) {
    const p = PubInput.parse(input)
    try { new Intl.DateTimeFormat('pt-BR', { timeZone: p.timezone }) } catch { throw new Error('Fuso horário inválido.') }
    const ep = this.store().getEpisode(p.episodeId)
    if (!ep) throw new Error('Episódio não encontrado.')
    if (p.profileId) {
      const prof = this.db().prepare('SELECT platform, ownership, project_id FROM profiles WHERE id=?').get(p.profileId) as Row | undefined
      if (!prof) throw new Error('Perfil não encontrado.')
      if (prof.platform !== p.platform) throw new Error('O perfil escolhido é de outra plataforma.')
      if (prof.ownership !== 'own') throw new Error('Só é possível agendar em perfis próprios.')
      if (prof.project_id !== ep.projectId) throw new Error('O perfil pertence a outro projeto.')
    }
    const utc = localToUtc(p.local, p.timezone)
    const key = createHash('sha256').update([p.episodeId, p.profileId ?? p.platform, utc].join('|')).digest('hex').slice(0, 32)
    const existing = this.db().prepare('SELECT id FROM publications WHERE idempotency_key=?').get(key) as Row | undefined
    if (existing) return this.get(existing.id)
    const id = randomUUID()
    this.db().prepare(`INSERT INTO publications(id,episode_id,profile_id,platform,scheduled_utc,timezone,status,mode,notes,idempotency_key,created_at,updated_at)
      VALUES (?,?,?,?,?,?,'planejada','manual',?,?,?,?)`).run(id, p.episodeId, p.profileId, p.platform, utc, p.timezone, p.notes, key, now(), now())
    if (['ideia', 'roteiro', 'producao', 'revisao', 'pronto'].includes(ep.status)) this.store().updateEpisode({ id: ep.id, status: 'agendado' })
    this.store().audit('schedule', 'publication', id, { platform: p.platform, utc })
    return this.get(id)
  }
  setStatus(id: string, status: (typeof PUB_STATUS)[number], externalUrl?: string) {
    if (!PUB_STATUS.includes(status)) throw new Error('Status inválido.')
    const pub = this.get(id)
    this.db().prepare('UPDATE publications SET status=?, external_id=COALESCE(?, external_id), updated_at=? WHERE id=?').run(status, externalUrl?.slice(0, 500) || null, now(), id)
    if (status === 'publicada_manual') this.store().updateEpisode({ id: pub.episodeId, status: 'publicado' })
    this.store().audit('status', 'publication', id, { status })
    return this.get(id)
  }
  remove(id: string) {
    if (!this.db().prepare('DELETE FROM publications WHERE id=?').run(id).changes) throw new Error('Publicação não encontrada.')
    this.store().audit('delete', 'publication', id)
  }

  /**
   * Gera pacote de publicação manual: pasta com manifesto, metadados, thumbnail e legenda copiados (pequenos)
   * e o vídeo referenciado por caminho + SHA-256 (cópia só se pedido). Nada é enviado a lugar nenhum.
   */
  async buildPackage(id: string, copyVideo = false) {
    const pub = this.get(id)
    const ep = this.store().getEpisode(pub.episodeId)!
    const assets = this.store().listAssets(ep.id)
    const meta = this.prod().selectedMetadata(ep.id, pub.platform)
    const scripts = this.prod().listScripts(ep.id)
    const video = assets.find((a) => a.role === 'video' && !a.missing)
    const thumb = assets.find((a) => a.role === 'thumbnail' && !a.missing)
    const srt = assets.find((a) => a.role === 'legenda' && !a.missing)
    const warnings: string[] = []
    if (!video) warnings.push('Nenhum vídeo vinculado ao episódio (função "video").')
    if (!meta) warnings.push(`Sem metadados salvos para ${PLATFORM_LABEL[pub.platform]}.`)
    else for (const c of meta.checks.filter((c) => c.level === 'erro')) warnings.push(`Metadados: ${c.message}`)
    if (!thumb && pub.platform === 'youtube') warnings.push('Sem thumbnail vinculada.')
    const pending = ep.checklist.filter((c) => !c.done).map((c) => c.text)
    if (pending.length) warnings.push(`Checklist pendente: ${pending.join('; ')}.`)
    const assetOrigins = assets.filter((a) => a.origin === 'desconhecido').map((a) => path.basename(a.path))
    if (assetOrigins.length) warnings.push(`Arquivos com origem desconhecida (revisar direitos): ${assetOrigins.join(', ')}.`)

    const dirName = `${pub.local.slice(0, 16).replace(/[:T]/g, '-')}_${safe(pub.projectName)}_${pub.platform}_${safe(ep.title)}`
    const dir = pub.packagePath && existsSync(pub.packagePath) ? pub.packagePath : path.join(this.workspace, 'publicacoes', dirName)
    await fsp.mkdir(dir, { recursive: true })
    const files: Record<string, { path: string; sha256: string | null; copied: boolean }> = {}
    const copySmall = async (a: { path: string; sha256: string | null } | undefined, key: string) => {
      if (!a) return
      const out = path.join(dir, `${key}${path.extname(a.path).toLowerCase()}`)
      await fsp.copyFile(a.path, out)
      files[key] = { path: path.basename(out), sha256: await sha256File(out), copied: true }
    }
    await copySmall(thumb, 'thumbnail')
    await copySmall(srt, 'legenda')
    if (video) {
      if (copyVideo) {
        const out = path.join(dir, `video${path.extname(video.path).toLowerCase()}`)
        if (!existsSync(out)) await fsp.copyFile(video.path, out)
        files.video = { path: path.basename(out), sha256: video.sha256, copied: true }
      } else files.video = { path: video.path, sha256: video.sha256, copied: false }
    }
    const txt = [
      `${PLATFORM_LABEL[pub.platform]} · ${pub.projectName}`,
      `Agendado para: ${pub.local.replace('T', ' ')} (${pub.timezone}) = ${pub.scheduledUtc} UTC`, '',
      meta?.title ? `TÍTULO\n${meta.title}\n` : '', meta ? `DESCRIÇÃO\n${meta.description}\n` : '',
      meta?.tags.length ? `TAGS\n${meta.tags.join(', ')}\n` : '', meta?.hashtags.length ? `HASHTAGS\n${meta.hashtags.join(' ')}\n` : '',
      warnings.length ? `ATENÇÃO\n- ${warnings.join('\n- ')}\n` : ''
    ].filter(Boolean).join('\n')
    await fsp.writeFile(path.join(dir, 'metadados.txt'), '﻿' + txt, 'utf8')
    const manifest = {
      app: 'DouradoStudio', kind: 'pacote-publicacao-manual', version: 1, generatedAt: now(), publicationId: pub.id, idempotencyKey: pub.id,
      project: pub.projectName, episode: { id: ep.id, title: ep.title, version: ep.version }, platform: pub.platform, profileId: pub.profileId,
      scheduled: { utc: pub.scheduledUtc, timezone: pub.timezone, local: pub.local }, metadata: meta && { title: meta.title, description: meta.description, tags: meta.tags, hashtags: meta.hashtags, version: meta.version, variant: meta.variant },
      script: scripts[0] ? { version: scripts[0].version } : null, files, warnings,
      note: 'Pacote para publicação MANUAL. O Dourado Studio não publicou nada. Confira direitos e políticas antes de enviar.'
    }
    await fsp.writeFile(path.join(dir, 'manifesto.json'), JSON.stringify(manifest, null, 2), 'utf8')
    this.db().prepare("UPDATE publications SET package_path=?, status=CASE WHEN status='planejada' THEN 'pacote_pronto' ELSE status END, updated_at=? WHERE id=?").run(dir, now(), id)
    this.store().audit('package', 'publication', id, { dir, warnings: warnings.length })
    return { dir, warnings }
  }
}

// ---------- Thumbnails ----------
const SaveThumb = z.object({
  name: z.string().min(1).max(80), episodeId: z.string().uuid().nullable().default(null),
  pngDataUrl: z.string().startsWith('data:image/png;base64,').max(30_000_000),
  jpgDataUrl: z.string().startsWith('data:image/jpeg;base64,').max(30_000_000).nullable().default(null),
  source: z.record(z.string(), z.unknown()), width: z.number().int(), height: z.number().int()
})
export class Thumbnails {
  constructor(private store: () => Store, public workspace: string) {}
  /** Salva PNG (+JPEG) e a fonte editável (JSON). Gera nome novo; nunca sobrescreve. */
  async save(input: unknown) {
    const t = SaveThumb.parse(input)
    const dir = path.join(this.workspace, 'thumbnails')
    await fsp.mkdir(dir, { recursive: true })
    let base = `${safe(t.name)}-${t.width}x${t.height}`
    for (let i = 1; existsSync(path.join(dir, base + '.png')); i++) base = `${safe(t.name)}-${t.width}x${t.height}-${i}`
    const png = Buffer.from(t.pngDataUrl.split(',')[1], 'base64')
    if (png.readUInt32BE(16) !== t.width || png.readUInt32BE(20) !== t.height) throw new Error('Dimensões do PNG não conferem.')
    const out: { png: string; jpg: string | null; source: string; pngBytes: number; jpgBytes: number | null; warnings: string[] } =
      { png: path.join(dir, base + '.png'), jpg: null, source: path.join(dir, base + '.thumb.json'), pngBytes: png.length, jpgBytes: null, warnings: [] }
    await fsp.writeFile(out.png, png)
    if (t.jpgDataUrl) {
      const jpg = Buffer.from(t.jpgDataUrl.split(',')[1], 'base64')
      out.jpg = path.join(dir, base + '.jpg'); out.jpgBytes = jpg.length
      await fsp.writeFile(out.jpg, jpg)
    }
    // limite de 2 MB do YouTube: valor comum, NÃO verificado nesta versão offline
    const best = Math.min(out.pngBytes, out.jpgBytes ?? Infinity)
    if (best > 2 * 1024 * 1024) out.warnings.push('Arquivo acima de 2 MB: o YouTube costuma recusar thumbnails maiores (limite não verificado nesta versão).')
    await fsp.writeFile(out.source, JSON.stringify({ app: 'DouradoStudio', kind: 'thumbnail-fonte', version: 1, savedAt: now(), width: t.width, height: t.height, ...t.source }, null, 2))
    if (t.episodeId) {
      await this.store().addAsset({ episodeId: t.episodeId, path: out.jpg ?? out.png, role: 'thumbnail', origin: 'proprio', rights: 'Composta no Thumbnail Studio' })
    }
    this.store().audit('create', 'thumbnail', null, { file: path.basename(out.png) })
    return out
  }
  async list() {
    const dir = path.join(this.workspace, 'thumbnails')
    try {
      const files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.thumb.json'))
      return files.map((f) => ({ source: path.join(dir, f), name: f.replace('.thumb.json', '') })).sort((a, b) => b.name.localeCompare(a.name)).slice(0, 200)
    } catch { return [] }
  }
  async loadSource(file: string) {
    const dir = path.join(this.workspace, 'thumbnails')
    const p = path.resolve(file)
    if (path.dirname(p) !== dir || !p.endsWith('.thumb.json')) throw new Error('Fonte fora da pasta de thumbnails.')
    return JSON.parse(await fsp.readFile(p, 'utf8'))
  }
}
