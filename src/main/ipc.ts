import { ipcMain, dialog, shell, BrowserWindow, app, clipboard, type IpcMainInvokeEvent } from 'electron'
import { existsSync, promises as fsp } from 'node:fs'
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
    restoreBackup: ((f: string, c: string) => ctx.backups.restore(s(f, 200), s(c, 50))) as any,

    // ---------- F2: produção ----------
    listIdeas: (pid) => ctx.prod.listIdeas(pid ? s(pid, 64) : undefined),
    similarIdeas: (pid, title, ex) => ctx.prod.similarIdeas(s(pid, 64), s(title, 300), ex ? s(ex, 64) : undefined),
    createIdea: (i, dup) => ctx.prod.createIdea(i, !!dup),
    updateIdea: (i) => ctx.prod.updateIdea(i),
    convertIdea: (id) => ctx.prod.convertIdea(s(id, 64)),
    deleteIdea: (id) => ctx.prod.deleteIdea(s(id, 64)),
    listCharacters: (pid) => ctx.prod.listCharacters(s(pid, 64)),
    saveCharacter: (i) => ctx.prod.saveCharacter(i),
    deleteCharacter: (id) => ctx.prod.deleteCharacter(s(id, 64)),
    listContinuity: (pid) => ctx.prod.listContinuity(s(pid, 64)),
    addContinuity: (i) => ctx.prod.addContinuity(i),
    deleteContinuity: (id) => ctx.prod.deleteContinuity(s(id, 64)),
    repetitionCheck: (pid, t) => ctx.prod.repetitionCheck(s(pid, 64), s(t, 300)),
    listScripts: (id) => ctx.prod.listScripts(s(id, 64)),
    saveScript: (i) => ctx.prod.saveScript(i),
    exportScriptMarkdown: (async (id: string) => {
      const md = ctx.prod.scriptMarkdown(s(id, 64))
      const r = await dialog.showSaveDialog({ defaultPath: 'roteiro.md', filters: [{ name: 'Markdown', extensions: ['md'] }] })
      if (r.canceled || !r.filePath) return null
      await fsp.writeFile(r.filePath, md, 'utf8')
      return r.filePath
    }) as any,
    listMetadata: (id) => ctx.prod.listMetadata(s(id, 64)),
    saveMetadata: (i) => ctx.prod.saveMetadata(i),
    selectMetadata: (id) => ctx.prod.selectMetadata(s(id, 64)),
    copyText: (t) => clipboard.writeText(s(t, 100000)),

    // ---------- Prompt Studio / Skills Vault / sons ----------
    listPrompts: (f) => ctx.library.listPrompts(f && typeof f === 'object' ? { q: f.q ? s(f.q, 200) : undefined, tool: f.tool ? s(f.tool, 60) : undefined, favorite: !!f.favorite } : {}),
    savePrompt: (i) => ctx.library.savePrompt(i),
    promptVersions: (id) => ctx.library.promptVersions(s(id, 64)),
    ratePrompt: (id, r, n) => ctx.library.ratePrompt(s(id, 64), Number(r), s(n ?? '', 1000)),
    deletePrompt: (id) => ctx.library.deletePrompt(s(id, 64)),
    exportPrompts: (async (fmt: 'json' | 'md') => {
      const f = fmt === 'md' ? 'md' : 'json'
      const r = await dialog.showSaveDialog({ defaultPath: `prompts.${f}`, filters: [{ name: f.toUpperCase(), extensions: [f] }] })
      if (r.canceled || !r.filePath) return null
      await fsp.writeFile(r.filePath, ctx.library.exportPrompts(f), 'utf8')
      return r.filePath
    }) as any,
    importPrompts: (async () => {
      const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Prompts', extensions: ['json', 'md'] }] })
      if (r.canceled) return null
      const st2 = await fsp.stat(r.filePaths[0])
      if (st2.size > 10 * 1024 * 1024) throw new Error('Arquivo grande demais (máx. 10 MB).')
      return ctx.library.importPrompts(await fsp.readFile(r.filePaths[0], 'utf8'))
    }) as any,
    listSkills: (q) => ctx.library.listSkills(q ? s(q, 200) : ''),
    skillBody: (id, v) => ctx.library.skillBody(s(id, 64), typeof v === 'number' ? v : undefined),
    importSkills: (async (folder?: string) => {
      let dir = folder ? s(folder, 1024) : null
      if (!dir) {
        const r = await dialog.showOpenDialog({ properties: ['openDirectory'], defaultPath: 'C:\\MEUS_ARQUIVOS\\Downloads_antigos_C\\PALITADAS\\SKILLS' })
        if (r.canceled) return null
        dir = r.filePaths[0]
      }
      return ctx.library.importSkills(dir)
    }) as any,
    setSkillStatus: (id, st2, a) => ctx.library.setSkillStatus(s(id, 64), st2, !!a),
    revertSkill: (id, v) => ctx.library.revertSkill(s(id, 64), Number(v)),
    indexSounds: (async (folder?: string) => {
      let dir = folder ? s(folder, 1024) : null
      if (!dir) {
        const r = await dialog.showOpenDialog({ properties: ['openDirectory'] })
        if (r.canceled) return null
        dir = r.filePaths[0]
      }
      return ctx.library.indexSounds(dir)
    }) as any,
    listSounds: (q) => ctx.library.listSounds(q ? s(q, 200) : ''),
    soundStats: () => ctx.library.soundStats(),

    // ---------- Mídia ----------
    mediaTools: (r) => ctx.media.tools(!!r),
    pickMediaFile: (async (kind: 'video' | 'image' | 'srt') => {
      const filters = kind === 'video' ? [{ name: 'Vídeo/áudio', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'mp3', 'wav', 'm4a'] }]
        : kind === 'image' ? [{ name: 'Imagem', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] : [{ name: 'Legenda', extensions: ['srt'] }]
      const r = await dialog.showOpenDialog({ properties: ['openFile'], filters })
      return r.canceled ? null : r.filePaths[0]
    }) as any,
    probe: ((f: string) => ctx.media.probe(s(f, 1024))) as any,
    extractFrames: (f, n) => ctx.media.extractFrames(s(f, 1024), typeof n === 'number' ? n : 8),
    cut: (i) => ctx.media.cut(i),
    transcribe: (f, lang, ep) => ctx.media.transcribe(s(f, 1024), (['pt', 'de', 'en', 'es', 'auto'].includes(lang) ? lang : 'auto') as any, ep ? s(ep, 64) : null),
    listTranscripts: () => ctx.media.listTranscripts(),
    getTranscript: (id) => ctx.media.getTranscript(s(id, 64)),
    saveTranscript: (id, segs) => ctx.media.saveTranscript(s(id, 64), segs),
    importSrt: (async (lang?: string) => {
      const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'SRT', extensions: ['srt'] }] })
      return r.canceled ? null : ctx.media.importSrt(r.filePaths[0], lang ? s(lang, 10) : 'pt')
    }) as any,
    exportTranscript: ((id: string, f: 'srt' | 'vtt' | 'txt') => ctx.media.exportTranscript(s(id, 64), (['srt', 'vtt', 'txt'].includes(f) ? f : 'srt') as any)) as any,
    burnSubtitles: ((id: string) => ctx.media.burnSubtitles(s(id, 64))) as any,
    qaCheck: (f, p) => ctx.media.qaCheck(s(f, 1024), p),
    listJobs: () => ctx.jobs.list(60),
    cancelJob: (id) => ctx.jobs.cancel(s(id, 64)),
    openPath: (f) => {
      // somente arquivos do workspace ou já conhecidos pelo banco
      const p = path.resolve(s(f, 1024))
      const known = p.toLowerCase().startsWith(ctx.workspace.toLowerCase() + path.sep) ||
        !!ctx.db.prepare('SELECT 1 FROM assets WHERE path=? UNION SELECT 1 FROM clips WHERE path=? OR srt_path=? OR thumb_path=? UNION SELECT 1 FROM transcripts WHERE source_path=? UNION SELECT 1 FROM sound_resources WHERE path=?').get(p, p, p, p, p, p)
      if (!known || !existsSync(p)) throw new Error('Caminho não permitido ou inexistente.')
      shell.showItemInFolder(p)
    },
    cortadorSessions: () => ctx.media.cortadorSessions(),
    importCortadorSession: (sess, pid) => ctx.media.importCortadorSession(s(sess, 200), pid ? s(pid, 64) : null),
    listClips: (pid) => ctx.media.listClips(pid ? s(pid, 64) : undefined),
    setClipProject: (id, pid) => ctx.media.setClipProject(s(id, 64), pid ? s(pid, 64) : null),
    openCortador: () => {
      const exe = ctx.media.tools().cortadorExe
      if (!exe) throw new Error('Cortador Automático não encontrado.')
      void shell.openPath(exe)
      st().audit('open', 'cortador', null, {})
    },
    imageDataUrl: ((f: string) => ctx.media.imageDataUrl(s(f, 1024))) as any,

    // ---------- Thumbnails / publicação ----------
    saveThumbnail: ((i: unknown) => ctx.thumbs.save(i)) as any,
    listThumbnails: (() => ctx.thumbs.list()) as any,
    loadThumbnailSource: ((f: string) => ctx.thumbs.loadSource(s(f, 1024))) as any,
    listPublications: (a, b) => ctx.publishing.list(a ? s(a, 40) : undefined, b ? s(b, 40) : undefined),
    schedulePublication: (i) => ctx.publishing.schedule(i),
    setPublicationStatus: (id, st2, url) => ctx.publishing.setStatus(s(id, 64), st2, url ? s(url, 500) : undefined),
    deletePublication: (id) => ctx.publishing.remove(s(id, 64)),
    buildPackage: ((id: string, copy?: boolean) => ctx.publishing.buildPackage(s(id, 64), !!copy)) as any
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
