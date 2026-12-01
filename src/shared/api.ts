import type {
  Project, Profile, Episode, Asset, SearchHit, AuditEntry, Settings, BackupInfo, BackupPreview, EpisodeHistory, Result
} from './contracts'

export interface DashboardItem {
  project: Project
  profiles: { ownership: string; platform: string; count: number }[]
  episodesByStatus: Record<string, number>
  upcoming: { id: string; title: string; dueDate: string }[]
}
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
}
export type ApiMethod = keyof Api
export const API_METHODS: ApiMethod[] = [
  'appInfo', 'dashboard', 'listProjects', 'createProject', 'updateProject', 'setProjectArchived', 'deleteProject',
  'listProfiles', 'addProfileByUrl', 'addProfileManual', 'updateProfile', 'deleteProfile', 'parseUrl',
  'listEpisodes', 'createEpisode', 'updateEpisode', 'deleteEpisode', 'episodeHistory',
  'listAssets', 'pickAndAddAsset', 'verifyAssets', 'unlinkAsset', 'showInFolder', 'openProfileUrl',
  'search', 'getSettings', 'updateSettings', 'pickExternalBackupDir', 'listAudit',
  'listBackups', 'createBackup', 'previewBackup', 'restoreBackup'
]
export type Bridge = { invoke<K extends ApiMethod>(method: K, ...args: Parameters<Api[K]>): Promise<Result<Awaited<ReturnType<Api[K]>>>> }
