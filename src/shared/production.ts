import { z } from 'zod'
import { PLATFORMS } from './contracts'

const id = z.string().uuid()
const t = (max: number) => z.string().trim().max(max)
const score = z.number().int().min(1).max(5)

export const IDEA_STATUS = ['nova', 'avaliando', 'aprovada', 'convertida', 'descartada'] as const
export const IdeaInput = z.object({
  projectId: id, title: t(200).min(1, 'Título obrigatório'), description: t(4000).default(''),
  impact: score.default(3), effort: score.default(3), confidence: score.default(3),
  hypothesis: t(1000).default(''), result: t(2000).default(''), status: z.enum(IDEA_STATUS).default('nova')
})
export const IdeaUpdate = IdeaInput.omit({ projectId: true }).partial().extend({ id })

export const CharacterInput = z.object({
  projectId: id, name: t(120).min(1, 'Nome obrigatório'), role: t(120).default(''), description: t(4000).default(''),
  visual: t(4000).default(''), voice: t(1000).default(''), notes: t(4000).default('')
})
export const CharacterUpdate = CharacterInput.omit({ projectId: true }).partial().extend({ id })

export const CONTINUITY_KIND = ['fato', 'decisao', 'tema', 'regra'] as const
export const ContinuityInput = z.object({ projectId: id, episodeId: id.nullable().default(null), kind: z.enum(CONTINUITY_KIND), text: t(2000).min(1) })

export const SceneSchema = z.object({
  seconds: z.number().min(0).max(36000).default(5), visual: t(2000).default(''), narration: t(4000).default(''),
  prompt: t(4000).default(''), tool: t(60).default('')
})
export const ScriptInput = z.object({
  episodeId: id, language: t(20).min(2), hooks: z.array(t(500)).max(10).default([]), body: t(100000).default(''),
  targetSeconds: z.number().int().min(1).max(36000).nullable().default(null), wordsPerMinute: z.number().int().min(60).max(260).default(150),
  status: z.enum(['rascunho', 'revisado', 'aprovado']).default('rascunho'), unverified: t(4000).default(''),
  scenes: z.array(SceneSchema).max(300).default([])
})

export const MetadataInput = z.object({
  episodeId: id, platform: z.enum(PLATFORMS), variant: z.enum(['A', 'B', 'C']).default('A'),
  title: t(500).default(''), description: t(10000).default(''), tags: z.array(t(100)).max(100).default([]),
  hashtags: z.array(t(100)).max(60).default([]), rationale: t(1000).default('')
})

/**
 * Limites por plataforma. Valores padrão editáveis em Configurações.
 * `verifiedAt: null` = NÃO verificados em fonte oficial nesta versão (offline). Conferir antes de confiar.
 */
export interface PlatformLimits { title: number; description: number; tagsChars: number; hashtags: number }
export const DEFAULT_LIMITS: Record<(typeof PLATFORMS)[number], PlatformLimits & { verifiedAt: string | null; source: string }> = {
  youtube: { title: 100, description: 5000, tagsChars: 500, hashtags: 15, verifiedAt: null, source: 'support.google.com/youtube (conferir)' },
  instagram: { title: 0, description: 2200, tagsChars: 0, hashtags: 30, verifiedAt: null, source: 'help.instagram.com (conferir)' },
  tiktok: { title: 0, description: 2200, tagsChars: 0, hashtags: 30, verifiedAt: null, source: 'support.tiktok.com (conferir)' },
  kwai: { title: 0, description: 1000, tagsChars: 0, hashtags: 30, verifiedAt: null, source: 'kwai.com (conferir)' }
}

export interface MetadataCheck { field: string; level: 'erro' | 'aviso'; message: string }
export function checkMetadata(m: { platform: (typeof PLATFORMS)[number]; title: string; description: string; tags: string[]; hashtags: string[] }, limits = DEFAULT_LIMITS[m.platform]): MetadataCheck[] {
  const out: MetadataCheck[] = []
  const len = (s: string) => [...s].length
  if (limits.title > 0) {
    if (!m.title.trim()) out.push({ field: 'title', level: 'erro', message: 'Título vazio.' })
    if (len(m.title) > limits.title) out.push({ field: 'title', level: 'erro', message: `Título com ${len(m.title)} caracteres (limite ${limits.title}).` })
    if (len(m.title) > 70) out.push({ field: 'title', level: 'aviso', message: 'Títulos acima de ~70 caracteres costumam ser cortados em celulares.' })
  }
  if (len(m.description) > limits.description) out.push({ field: 'description', level: 'erro', message: `Descrição com ${len(m.description)} caracteres (limite ${limits.description}).` })
  const tagChars = m.tags.reduce((a, t) => a + len(t) + (t.includes(' ') ? 2 : 0), 0) + Math.max(0, m.tags.length - 1)
  if (limits.tagsChars > 0 && tagChars > limits.tagsChars) out.push({ field: 'tags', level: 'erro', message: `Tags somam ~${tagChars} caracteres (limite ${limits.tagsChars}).` })
  if (limits.tagsChars === 0 && m.tags.length) out.push({ field: 'tags', level: 'aviso', message: 'Esta plataforma não usa campo de tags; use hashtags na legenda.' })
  const allHash = [...m.hashtags, ...(m.description.match(/#[\p{L}\p{N}_]+/gu) ?? [])]
  const uniqHash = new Set(allHash.map((h) => h.toLowerCase().replace(/^#/, '')))
  if (uniqHash.size > limits.hashtags) out.push({ field: 'hashtags', level: 'erro', message: `${uniqHash.size} hashtags (limite ${limits.hashtags}).` })
  const dup = m.tags.map((x) => x.toLowerCase()).filter((x, i, a) => a.indexOf(x) !== i)
  if (dup.length) out.push({ field: 'tags', level: 'aviso', message: `Tags repetidas: ${[...new Set(dup)].join(', ')}.` })
  const letters = m.title.replace(/[^\p{L}]/gu, '')
  if (letters.length > 12 && letters === letters.toUpperCase()) out.push({ field: 'title', level: 'aviso', message: 'Título todo em CAIXA ALTA: teste contra uma variante normal antes de padronizar.' })
  if (!limits.verifiedAt) out.push({ field: 'limites', level: 'aviso', message: `Limites de ${m.platform} não verificados em fonte oficial nesta versão.` })
  return out
}

/** Estimativas determinísticas de roteiro (não são duração de render). */
export function scriptStats(body: string, wpm: number, scenes: { seconds: number }[]) {
  const words = (body.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length
  return {
    words,
    estimatedSeconds: Math.round((words / wpm) * 60),
    scenesSeconds: scenes.reduce((a, s) => a + (s.seconds || 0), 0)
  }
}

/** Normaliza título para deduplicação de ideias. */
export function normTitle(s: string) {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()
}
const STOP = new Set(['a', 'o', 'as', 'os', 'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'um', 'uma', 'que', 'por', 'para', 'com', 'no', 'na', 'der', 'die', 'das', 'und', 'the', 'of'])
export function similarity(a: string, b: string) {
  const ta = new Set(normTitle(a).split(' ').filter((w) => w && !STOP.has(w)))
  const tb = new Set(normTitle(b).split(' ').filter((w) => w && !STOP.has(w)))
  if (!ta.size || !tb.size) return 0
  let inter = 0
  for (const w of ta) if (tb.has(w)) inter++
  return inter / (ta.size + tb.size - inter)
}
export const ideaPriority = (i: { impact: number; effort: number; confidence: number }) => Math.round(((i.impact * i.confidence) / i.effort) * 10) / 10

// SRT / VTT
export interface Segment { start: number; end: number; text: string }
const pad = (n: number, w = 2) => String(n).padStart(w, '0')
export function fmtTime(sec: number, sep = ',') {
  const ms = Math.max(0, Math.round(sec * 1000))
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${sep}${pad(ms % 1000, 3)}`
}
export function toSrt(segs: Segment[]) {
  return segs.map((s, i) => `${i + 1}\n${fmtTime(s.start)} --> ${fmtTime(s.end)}\n${s.text.trim()}\n`).join('\n')
}
export function toVtt(segs: Segment[]) {
  return 'WEBVTT\n\n' + segs.map((s) => `${fmtTime(s.start, '.')} --> ${fmtTime(s.end, '.')}\n${s.text.trim()}\n`).join('\n')
}
export function parseSrt(src: string): Segment[] {
  const out: Segment[] = []
  const toSec = (t: string) => { const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(t); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0').slice(0, 3) / 1000 : NaN }
  for (const block of src.replace(/^﻿/, '').replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.trim().split('\n')
    const ti = lines.findIndex((l) => l.includes('-->'))
    if (ti < 0) continue
    const [a, b] = lines[ti].split('-->').map((x) => toSec(x.trim()))
    if (Number.isNaN(a) || Number.isNaN(b)) continue
    out.push({ start: a, end: b, text: lines.slice(ti + 1).join('\n') })
  }
  return out
}
export function validateSegments(segs: Segment[]): string[] {
  const errs: string[] = []
  segs.forEach((s, i) => {
    if (!(s.end > s.start)) errs.push(`#${i + 1}: fim deve ser maior que início.`)
    if (i && s.start < segs[i - 1].end - 0.001) errs.push(`#${i + 1}: sobrepõe a legenda anterior.`)
    if (!s.text.trim()) errs.push(`#${i + 1}: texto vazio.`)
  })
  return errs
}
