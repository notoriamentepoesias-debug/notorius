import { z } from 'zod'

export const PLATFORMS = ['youtube', 'instagram', 'tiktok', 'kwai'] as const
export const OWNERSHIP = ['own', 'competitor', 'reference'] as const
export const EPISODE_STATUS = ['ideia', 'roteiro', 'producao', 'revisao', 'pronto', 'agendado', 'publicado', 'arquivado'] as const
export const STATUS_LABEL: Record<(typeof EPISODE_STATUS)[number], string> = {
  ideia: 'Ideia', roteiro: 'Roteiro', producao: 'Produção', revisao: 'Revisão', pronto: 'Pronto',
  agendado: 'Agendado', publicado: 'Publicado', arquivado: 'Arquivado'
}
export const PLATFORM_LABEL: Record<(typeof PLATFORMS)[number], string> = {
  youtube: 'YouTube', instagram: 'Instagram', tiktok: 'TikTok', kwai: 'Kwai'
}
export const OWNERSHIP_LABEL: Record<(typeof OWNERSHIP)[number], string> = {
  own: 'Próprio', competitor: 'Concorrente', reference: 'Referência'
}

const id = z.string().uuid()
const text = (max: number) => z.string().trim().max(max)
const list = z.array(text(80)).max(50)

export const ProjectInput = z.object({
  name: text(120).min(1, 'Nome obrigatório'),
  language: text(20).min(2),
  niche: text(300).default(''),
  style: text(300).default(''),
  platforms: z.array(z.enum(PLATFORMS)).max(4).default([]),
  keywords: list.default([]),
  countries: list.default([]),
  formats: list.default([]),
  audience: text(300).default(''),
  goals: text(500).default(''),
  frequency: text(120).default(''),
  exclusions: list.default([]),
  notes: text(4000).default('')
})
export type ProjectInput = z.infer<typeof ProjectInput>
export const ProjectUpdate = ProjectInput.partial().extend({ id })

export const ProfileInput = z.object({
  projectId: id,
  url: text(2048).min(1),
  ownership: z.enum(OWNERSHIP),
  displayName: text(120).default(''),
  language: text(20).default(''),
  notes: text(2000).default('')
})
export type ProfileInput = z.infer<typeof ProfileInput>
export const ProfileManualInput = z.object({
  projectId: id,
  platform: z.enum(PLATFORMS),
  handle: text(120).min(1),
  ownership: z.enum(OWNERSHIP),
  displayName: text(120).default(''),
  language: text(20).default(''),
  notes: text(2000).default('')
})
export const ProfileUpdate = z.object({
  id, ownership: z.enum(OWNERSHIP).optional(), displayName: text(120).optional(),
  language: text(20).optional(), notes: text(2000).optional()
})

export const EpisodeInput = z.object({
  projectId: id,
  title: text(200).min(1, 'Título obrigatório'),
  status: z.enum(EPISODE_STATUS).default('ideia'),
  summary: text(4000).default(''),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  hours: z.number().min(0).max(10000).nullable().default(null),
  cost: z.number().min(0).max(1e9).nullable().default(null)
})
export const EpisodeUpdate = EpisodeInput.omit({ projectId: true }).partial().extend({
  id,
  checklist: z.array(z.object({ text: text(200).min(1), done: z.boolean() })).max(100).optional()
})

export const AssetInput = z.object({
  episodeId: id,
  path: text(1024).min(3),
  role: z.enum(['video', 'audio', 'roteiro', 'thumbnail', 'legenda', 'projeto', 'outro']).default('outro'),
  origin: z.enum(['proprio', 'licenciado', 'terceiro_autorizado', 'desconhecido']).default('proprio'),
  rights: text(500).default('')
})

export const SettingsInput = z.object({
  timezone: text(60).min(1).optional(),
  backupIntervalHours: z.number().int().min(1).max(168).optional(),
  backupHourlyKeep: z.number().int().min(1).max(200).optional(),
  backupDailyKeep: z.number().int().min(1).max(365).optional(),
  backupMaxMB: z.number().int().min(50).max(1_000_000).optional(),
  externalBackupDir: z.string().max(1024).nullable().optional(),
  ffmpegDir: z.string().max(1024).nullable().optional(),
  cortadorProgramDir: z.string().max(1024).nullable().optional(),
  cortadorOutputDir: z.string().max(1024).nullable().optional(),
  whisperThreads: z.number().int().min(1).max(16).optional(),
  whisperModel: z.enum(["base", "small"]).optional()
})
export type Settings = Required<z.infer<typeof SettingsInput>>
export const DEFAULT_SETTINGS: Settings = {
  timezone: 'America/Sao_Paulo', backupIntervalHours: 1, backupHourlyKeep: 24, backupDailyKeep: 7,
  backupMaxMB: 2048, externalBackupDir: null,
  ffmpegDir: null, cortadorProgramDir: null, cortadorOutputDir: null, whisperThreads: 4, whisperModel: "small"
}

// Tipos de saída
export interface Project extends ProjectInput { id: string; createdAt: string; updatedAt: string; archived: boolean }
export interface Profile {
  id: string; projectId: string; platform: (typeof PLATFORMS)[number]; kind: string; idType: string
  externalId: string; url: string; ownership: (typeof OWNERSHIP)[number]; displayName: string
  language: string; notes: string; needsResolution: boolean; source: 'url' | 'manual'; createdAt: string
}
export interface Episode {
  id: string; projectId: string; title: string; status: (typeof EPISODE_STATUS)[number]; version: number
  summary: string; dueDate: string | null; hours: number | null; cost: number | null
  checklist: { text: string; done: boolean }[]; createdAt: string; updatedAt: string
}
export interface Asset {
  id: string; episodeId: string; path: string; role: string; sha256: string | null; size: number | null
  mime: string; origin: string; rights: string; missing: boolean; createdAt: string
}
export interface SearchHit { entityType: string; entityId: string; title: string; snippet: string; projectId: string | null }
export interface AuditEntry { id: number; at: string; actor: string; action: string; entityType: string; entityId: string | null; details: string }
export interface BackupInfo { file: string; createdAt: string; kind: string; size: number; sha256: string; verified: boolean }
export interface BackupPreview { file: string; ok: boolean; integrity: string; counts: Record<string, number>; createdAt: string | null; error?: string }
export interface EpisodeHistory { at: string; field: string; oldValue: string | null; newValue: string | null }

export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

/**
 * Parse de atualização parcial: valida com o schema, mas mantém SOMENTE as chaves enviadas.
 * (No zod 4, `.partial()` ainda aplica `.default()`, o que apagaria campos não enviados.)
 */
export function parsePartial<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const parsed = schema.parse(input) as Record<string, unknown>
  const sent = input && typeof input === 'object' ? new Set(Object.keys(input as object)) : new Set<string>()
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => sent.has(k))) as z.infer<S>
}
