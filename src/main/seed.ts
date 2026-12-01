import type { DB } from './db/database'
import type { Store } from './services/store'

// Projetos iniciais editáveis.
export const INITIAL_PROJECTS = [
  { name: 'Palitadas', language: 'pt-BR', niche: 'Histórias bíblicas e históricas', style: 'Animação 2D (bonecos de palito)', platforms: ['youtube', 'instagram', 'tiktok'], formats: ['longo', 'shorts'] },
  { name: 'DouradoVerse', language: 'pt-BR', niche: 'Histórias animadas', style: 'Animação', platforms: ['youtube', 'instagram', 'tiktok', 'kwai'], formats: ['longo', 'shorts'] },
  { name: 'Mini Architekt', language: 'de', niche: 'Construção civil e arquitetura', style: 'Low-poly 3D', platforms: ['youtube', 'tiktok'], formats: ['shorts', 'longo'], countries: ['DE', 'AT', 'CH'] },
  { name: 'Ouro Clips', language: 'pt-BR', niche: 'Cortes', style: 'Cortes verticais', platforms: ['youtube'], formats: ['shorts'], notes: 'Conteúdo reutilizado: confirmar titularidade/autorização de cada material. Monetização não garantida.' }
] as const

// Perfis próprios informados pelo usuário em 27/11/2026 (links reais fornecidos por ele; nada inventado).
export const OWN_PROFILES: { project: string; url: string; displayName: string }[] = [
  { project: 'Mini Architekt', url: 'https://www.youtube.com/channel/UCfHqH9sI3ruEyUrGqVWEG4g', displayName: 'MiniArchitekt :)' },
  { project: 'Mini Architekt', url: 'https://www.tiktok.com/@miniarquitetoo', displayName: '' },
  { project: 'Palitadas', url: 'https://www.youtube.com/@palitadaa', displayName: '' },
  { project: 'Palitadas', url: 'https://www.tiktok.com/@palitada.ia', displayName: '' },
  { project: 'Ouro Clips', url: 'https://www.youtube.com/@OuroClipss', displayName: '' },
  { project: 'DouradoVerse', url: 'https://www.tiktok.com/@douradoverse', displayName: '' },
  { project: 'DouradoVerse', url: 'https://www.kwai.com/@douradoverse', displayName: '' }
]

const flag = (db: DB, key: string) => !!db.prepare('SELECT 1 FROM settings WHERE key=?').get(key)
const setFlag = (db: DB, key: string) => db.prepare("INSERT INTO settings(key,value,updated_at) VALUES (?,'true',?)").run(key, new Date().toISOString())

/** Semeia uma única vez por item; depois o usuário pode editar/excluir livremente sem que volte. */
export function seedIfFirstRun(db: DB, store: Store): boolean {
  let changed = false
  if (!flag(db, '_seeded')) {
    for (const p of INITIAL_PROJECTS) store.createProject({ ...p, platforms: [...p.platforms], formats: [...p.formats], countries: 'countries' in p ? [...p.countries] : [] })
    setFlag(db, '_seeded'); changed = true
  }
  if (!flag(db, '_seeded_own_profiles_v1')) {
    const projects = store.listProjects(true)
    for (const o of OWN_PROFILES) {
      const proj = projects.find((p) => p.name === o.project)
      if (!proj) continue
      try { store.addProfileByUrl({ projectId: proj.id, url: o.url, ownership: 'own', displayName: o.displayName }) } catch { /* já existe ou plataforma desativada pelo usuário */ }
    }
    setFlag(db, '_seeded_own_profiles_v1'); changed = true
  }
  return changed
}
