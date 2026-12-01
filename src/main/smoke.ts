import type { BrowserWindow } from 'electron'
import type { AppContext } from './context'

// Teste de fumaça do app real (Electron + renderer + IPC). Nunca usa rede, nunca publica nada.
async function waitFor(win: BrowserWindow, js: string, timeoutMs = 20000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try { if (await win.webContents.executeJavaScript(js)) return true } catch { /* página carregando */ }
    await new Promise((r) => setTimeout(r, 200))
  }
  return false
}

export async function runSmoke(mode: 'write' | 'verify', ctx: AppContext, win: BrowserWindow, blocked: () => number) {
  const checks: Record<string, boolean | string> = {}
  const s = ctx.store
  await new Promise<void>((r) => win.webContents.once('did-finish-load', () => r()))
  checks.rendererDashboard = await waitFor(win, `!!document.querySelector('[data-testid="dashboard"]') && document.body.innerText.includes('Palitadas')`)
  checks.ipcFromRenderer = await win.webContents.executeJavaScript(`window.ds.invoke('listProjects').then(r => r.ok && r.data.length >= 4)`)
  checks.rendererHasNoNode = await win.webContents.executeJavaScript(`typeof require === 'undefined' && typeof process === 'undefined'`)
  // camada 1: CSP do renderer recusa fetch externo
  checks.cspBlocksFetch = await win.webContents.executeJavaScript(`fetch('https://example.com').then(()=>false).catch(()=>true)`)
  // camada 2: filtro de sessão cancela qualquer requisição externa (mesmo sem CSP)
  const before = blocked()
  const { BrowserWindow: BW } = await import('electron')
  const probe = new BW({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
  await probe.loadURL('https://example.com').catch(() => {})
  probe.destroy()
  checks.sessionBlocksNetwork = blocked() > before

  if (mode === 'write') {
    const names = s.listProjects().map((p) => p.name)
    checks.seed4 = ['Palitadas', 'DouradoVerse', 'Mini Architekt', 'Ouro Clips'].every((n) => names.includes(n))
    const pal = s.listProjects().find((p) => p.name === 'Palitadas')!
    s.addProfileByUrl({ projectId: pal.id, url: 'https://www.youtube.com/@smoke_teste_fixture', ownership: 'own', displayName: 'FIXTURE smoke' })
    try { s.addProfileByUrl({ projectId: pal.id, url: 'https://evil.example.com/@x', ownership: 'own' }); checks.rejectsBadUrl = false } catch { checks.rejectsBadUrl = true }
    s.createEpisode({ projectId: pal.id, title: 'FIXTURE episódio smoke', status: 'roteiro' })
    const b = await ctx.backups.create('manual')
    checks.backup = (await ctx.backups.verify(b.file)).ok
  } else {
    checks.persistedProfile = s.listProfiles().some((p) => p.externalId === '@smoke_teste_fixture')
    checks.persistedEpisode = s.listEpisodes().some((e) => e.title === 'FIXTURE episódio smoke')
    const manual = (await ctx.backups.list()).find((b) => b.kind === 'manual')!
    const ep = s.listEpisodes().find((e) => e.title === 'FIXTURE episódio smoke')!
    s.deleteEpisode(ep.id)
    await ctx.backups.restore(manual.file, 'RESTAURAR')
    checks.restoreBringsBack = ctx.store.listEpisodes().some((e) => e.title === 'FIXTURE episódio smoke')
    checks.searchWorks = ctx.store.search('smoke').length > 0
  }
  return { ok: Object.values(checks).every((v) => v === true), mode, checks }
}
