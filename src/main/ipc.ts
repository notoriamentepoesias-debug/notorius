import { ipcMain, dialog, shell, BrowserWindow, app, type IpcMainInvokeEvent } from 'electron'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { API_METHODS, type Api } from '../shared/api'
import { parsePlatformUrl } from '../shared/urls'
import type { AppContext } from './context'

const s = (v: unknown, max = 4096) => { if (typeof v !== 'string' || v.length > max) throw new Error('Parâmetro inválido.'); return v }

export function buildApi(ctx: AppContext, isTrustedOrigin: (url: string) => boolean): Api {
  const st = () => ctx.store
  return {
    appInfo: () => ({ version: app.getVersion(), dataDir: ctx.dataDir, dbFile: ctx.dbFile, backupDir: ctx.backups.dir, online: false, backupError: ctx.backups.lastError }),
    dashboard: () => st().dashboard(),
    listProjects: (inc) => st().listProjects(!!inc),
    createProject: (i) => st().createProject(i),
    updateProject: (i) => st().updateProject(i),
    setProjectArchived: (id, a) => st().setProjectArchived(s(id, 64), !!a),
    deleteProject: (id, c) => st().deleteProject(s(id, 64), s(c, 200)),
    listProfiles: (pid) => st().listProfiles(pid ? s(pid, 64) : undefined),
    addProfileByUrl: (i) => st().addProfileByUrl(i),
    addProfileManual: (i) => st().addProfileManual(i),
    updateProfile: (i) => st().updateProfile(i),
    deleteProfile: (id) => st().deleteProfile(s(id, 64)),
    parseUrl: (u) => parsePlatformUrl(s(u, 2048)),
    listEpisodes: (pid) => st().listEpisodes(pid ? s(pid, 64) : undefined),
    createEpisode: (i) => st().createEpisode(i),
    updateEpisode: (i) => st().updateEpisode(i),
    deleteEpisode: (id) => st().deleteEpisode(s(id, 64)),
    episodeHistory: (id) => st().episodeHistory(s(id, 64)),
    listAssets: (id) => st().listAssets(s(id, 64)),
    pickAndAddAsset: (async (episodeId: string, role: string, origin: string) => {
      const win = BrowserWindow.getFocusedWindow()
      const r = await (win ? dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] }) : dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] }))
      if (r.canceled) return []
      const out: unknown[] = []
      for (const p of r.filePaths) out.push(await st().addAsset({ episodeId, path: p, role, origin }))
      return out
    }) as any,
    verifyAssets: ((id: string) => st().verifyAssets(s(id, 64))) as any,
    unlinkAsset: (id) => st().unlinkAsset(s(id, 64)),
    showInFolder: (p) => {
      // só abre caminhos já vinculados no banco
      const known = ctx.db.prepare('SELECT 1 FROM assets WHERE path=?').get(s(p, 1024))
      if (!known || !existsSync(p)) throw new Error('Arquivo não vinculado ou inexistente.')
      shell.showItemInFolder(path.resolve(p))
    },
    openProfileUrl: (u) => {
      const r = parsePlatformUrl(s(u, 2048))
      if (!r.ok) throw new Error(r.error)
      void shell.openExternal(r.value.normalizedUrl) // somente domínios de plataforma validados, no navegador padrão
    },
    search: (q) => st().search(s(q, 300)),
    getSettings: () => st().getSettings(),
    updateSettings: (i) => { const r = st().updateSettings(i); ctx.backups.start(); return r },
    pickExternalBackupDir: (async () => {
      const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
      return r.canceled ? null : r.filePaths[0]
    }) as any,
    listAudit: (l) => st().listAudit(typeof l === 'number' ? l : 200),
    listBackups: (() => ctx.backups.list()) as any,
    createBackup: (() => ctx.backups.create('manual')) as any,
    previewBackup: ((f: string) => ctx.backups.preview(s(f, 200))) as any,
    restoreBackup: ((f: string, c: string) => ctx.backups.restore(s(f, 200), s(c, 50))) as any
  }
}

export function registerIpc(ctx: AppContext, isTrustedOrigin: (url: string) => boolean) {
  const api = buildApi(ctx, isTrustedOrigin)
  for (const m of API_METHODS) {
    ipcMain.handle('ds:' + m, async (e: IpcMainInvokeEvent, ...args: unknown[]) => {
      const url = e.senderFrame?.url ?? ''
      if (!isTrustedOrigin(url)) return { ok: false, error: 'Origem não autorizada.' }
      try {
        return { ok: true, data: await (api[m] as (...a: unknown[]) => unknown)(...args) }
      } catch (err: any) {
        const msg = err?.issues ? err.issues.map((i: any) => `${i.path.join('.')}: ${i.message}`).join('; ') : String(err?.message ?? err)
        return { ok: false, error: msg }
      }
    })
  }
  return api
}
