import type {
  Project, Profile, Episode, Asset, SearchHit, AuditEntry, Settings, BackupInfo, BackupPreview, EpisodeHistory, Result
} from './contracts'

export interface DashboardItem {
  project: Project
  profiles: { ownership: string; platform: string; count: number }[]
  episodesByStatus: Record<string, number>
  upcoming: { id: string; title: string; dueDate: string }[]
}
import type { Production } from '../main/services/production'
import type { Library } from '../main/services/library'
import type { Media, QaPreset } from '../main/services/media'
import type { Publishing, Thumbnails } from '../main/services/publishing'
import type { JobManager } from '../main/jobs/jobs'
type R<T extends (...a: any) => any> = Awaited<ReturnType<T>>

export interface AppInfo { version: string; dataDir: string; dbFile: string; backupDir: string; online: boolean; backupError: string | null }

/** Contrato IPC: nome do método → assinatura. Toda chamada retorna Result<T>. */
export interface Api {
  appInfo(): AppInfo
  dashboard(): DashboardItem[]
  listProjects(includeArchived?: boolean): Project[]
  createProject(input: unknown): Project
  updateProject(input: unknown): Project
  setProjectArchived(id: string, archived: boolean): void
  deleteProject(id: string, confirmName: string): void
  listProfiles(projectId?: string): Profile[]
  addProfileByUrl(input: unknown): Profile
  addProfileManual(input: unknown): Profile
  updateProfile(input: unknown): Profile
  deleteProfile(id: string): void
  parseUrl(url: string): unknown
  listEpisodes(projectId?: string): Episode[]
  createEpisode(input: unknown): Episode
  updateEpisode(input: unknown): Episode
  deleteEpisode(id: string): void
  episodeHistory(id: string): EpisodeHistory[]
  listAssets(episodeId: string): Asset[]
  pickAndAddAsset(episodeId: string, role: string, origin: string): Asset[]
  verifyAssets(episodeId: string): { id: string; status: 'ok' | 'missing' | 'changed' }[]
  unlinkAsset(id: string): void
  showInFolder(filePath: string): void
  openProfileUrl(url: string): void
  search(q: string): SearchHit[]
  getSettings(): Settings
  updateSettings(input: unknown): Settings
  pickExternalBackupDir(): string | null
  listAudit(limit?: number): AuditEntry[]
  listBackups(): BackupInfo[]
  createBackup(): BackupInfo
  previewBackup(file: string): BackupPreview
  restoreBackup(file: string, confirm: string): { safetyBackup: string }
  // F2 — produção
  listIdeas(projectId?: string): R<Production['listIdeas']>
  similarIdeas(projectId: string, title: string, excludeId?: string): R<Production['similarIdeas']>
  createIdea(input: unknown, allowDuplicate?: boolean): R<Production['createIdea']>
  updateIdea(input: unknown): R<Production['updateIdea']>
  convertIdea(id: string): Episode
  deleteIdea(id: string): void
  listCharacters(projectId: string): R<Production['listCharacters']>
  saveCharacter(input: unknown): R<Production['saveCharacter']>
  deleteCharacter(id: string): void
  listContinuity(projectId: string): R<Production['listContinuity']>
  addContinuity(input: unknown): string
  deleteContinuity(id: string): void
  repetitionCheck(projectId: string, title: string): R<Production['repetitionCheck']>
  listScripts(episodeId: string): R<Production['listScripts']>
  saveScript(input: unknown): R<Production['saveScript']>
  exportScriptMarkdown(scriptId: string): string | null
  listMetadata(episodeId: string): R<Production['listMetadata']>
  saveMetadata(input: unknown): R<Production['saveMetadata']>
  selectMetadata(id: string): void
  copyText(text: string): void
  // Prompt Studio / Skills Vault / sons
  listPrompts(filter?: { q?: string; tool?: string; favorite?: boolean }): R<Library['listPrompts']>
  savePrompt(input: unknown): R<Library['savePrompt']>
  promptVersions(id: string): R<Library['promptVersions']>
  ratePrompt(id: string, rating: number, note: string): void
  deletePrompt(id: string): void
  exportPrompts(format: 'json' | 'md'): string | null
  importPrompts(): { imported: number; skipped: number } | null
  listSkills(q?: string): R<Library['listSkills']>
  skillBody(id: string, version?: number): R<Library['skillBody']>
  importSkills(folder?: string): R<Library['importSkills']> | null
  setSkillStatus(id: string, status: 'aprovada' | 'rejeitada' | 'pendente', active: boolean): void
  revertSkill(id: string, version: number): void
  indexSounds(folder?: string): R<Library['indexSounds']> | null
  listSounds(q?: string): R<Library['listSounds']>
  soundStats(): R<Library['soundStats']>
  // Mídia e jobs
  mediaTools(refresh?: boolean): R<Media['tools']>
  pickMediaFile(kind: 'video' | 'image' | 'srt'): string | null
  probe(file: string): R<Media['probe']>
  extractFrames(file: string, count?: number): string
  cut(input: unknown): string
  transcribe(file: string, language: 'pt' | 'de' | 'en' | 'es' | 'auto', episodeId?: string | null): string
  listTranscripts(): R<Media['listTranscripts']>
  getTranscript(id: string): R<Media['getTranscript']>
  saveTranscript(id: string, segments: { start: number; end: number; text: string }[]): void
  importSrt(language?: string): string | null
  exportTranscript(id: string, format: 'srt' | 'vtt' | 'txt'): string
  burnSubtitles(transcriptId: string): string
  qaCheck(file: string, preset: QaPreset): string
  listJobs(): R<JobManager['list']>
  cancelJob(id: string): boolean
  openPath(file: string): void
  cortadorSessions(): R<Media['cortadorSessions']>
  importCortadorSession(session: string, projectId: string | null): string
  listClips(projectId?: string): R<Media['listClips']>
  setClipProject(id: string, projectId: string | null): void
  openCortador(): void
  imageDataUrl(file: string): string
  // Thumbnails / publicação
  saveThumbnail(input: unknown): R<Thumbnails['save']>
  listThumbnails(): R<Thumbnails['list']>
  loadThumbnailSource(file: string): any
  listPublications(fromUtc?: string, toUtc?: string): R<Publishing['list']>
  schedulePublication(input: unknown): R<Publishing['schedule']>
  setPublicationStatus(id: string, status: 'planejada' | 'pacote_pronto' | 'publicada_manual' | 'cancelada', externalUrl?: string): R<Publishing['setStatus']>
  deletePublication(id: string): void
  buildPackage(id: string, copyVideo?: boolean): R<Publishing['buildPackage']>
}
export type ApiMethod = keyof Api
export const API_METHODS: ApiMethod[] = [
  'appInfo', 'dashboard', 'listProjects', 'createProject', 'updateProject', 'setProjectArchived', 'deleteProject',
  'listProfiles', 'addProfileByUrl', 'addProfileManual', 'updateProfile', 'deleteProfile', 'parseUrl',
  'listEpisodes', 'createEpisode', 'updateEpisode', 'deleteEpisode', 'episodeHistory',
  'listAssets', 'pickAndAddAsset', 'verifyAssets', 'unlinkAsset', 'showInFolder', 'openProfileUrl',
  'search', 'getSettings', 'updateSettings', 'pickExternalBackupDir', 'listAudit',
  'listBackups', 'createBackup', 'previewBackup', 'restoreBackup',
  'listIdeas', 'similarIdeas', 'createIdea', 'updateIdea', 'convertIdea', 'deleteIdea', 'listCharacters', 'saveCharacter', 'deleteCharacter',
  'listContinuity', 'addContinuity', 'deleteContinuity', 'repetitionCheck', 'listScripts', 'saveScript', 'exportScriptMarkdown',
  'listMetadata', 'saveMetadata', 'selectMetadata', 'copyText',
  'listPrompts', 'savePrompt', 'promptVersions', 'ratePrompt', 'deletePrompt', 'exportPrompts', 'importPrompts',
  'listSkills', 'skillBody', 'importSkills', 'setSkillStatus', 'revertSkill', 'indexSounds', 'listSounds', 'soundStats',
  'mediaTools', 'pickMediaFile', 'probe', 'extractFrames', 'cut', 'transcribe', 'listTranscripts', 'getTranscript', 'saveTranscript',
  'importSrt', 'exportTranscript', 'burnSubtitles', 'qaCheck', 'listJobs', 'cancelJob', 'openPath', 'cortadorSessions',
  'importCortadorSession', 'listClips', 'setClipProject', 'openCortador', 'imageDataUrl',
  'saveThumbnail', 'listThumbnails', 'loadThumbnailSource', 'listPublications', 'schedulePublication', 'setPublicationStatus',
  'deletePublication', 'buildPackage'
]
export type Bridge = { invoke<K extends ApiMethod>(method: K, ...args: Parameters<Api[K]>): Promise<Result<Awaited<ReturnType<Api[K]>>>> }
