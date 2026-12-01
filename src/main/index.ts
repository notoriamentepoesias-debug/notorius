import { app, BrowserWindow, session, Menu } from 'electron'
import path from 'node:path'
import { writeFileSync } from 'node:fs'
import { AppContext } from './context'
import { registerIpc } from './ipc'
import { runSmoke } from './smoke'

const argv = process.argv
const arg = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=')
const smokeMode = arg('smoke') as 'write' | 'verify' | undefined
const dataDirArg = arg('data-dir')
if (dataDirArg) app.setPath('userData', path.resolve(dataDirArg))
else app.setPath('userData', path.join(app.getPath('appData'), 'DouradoStudio'))

if (!smokeMode && !app.requestSingleInstanceLock()) app.quit()

const DEV_URL = process.env['ELECTRON_RENDERER_URL']
const isTrustedOrigin = (url: string) => {
  if (DEV_URL && url.startsWith(DEV_URL)) return true
  return url.startsWith('file://') && url.includes('/out/renderer/') || url.startsWith('file://') && url.includes('app.asar')
}

let ctx: AppContext
let win: BrowserWindow | null = null
let blockedRequests = 0

function hardenSession() {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  ses.setPermissionCheckHandler(() => false)
  // Offline por padrão: nenhuma requisição de rede sai do renderer (exceto servidor de dev em 127.0.0.1/localhost).
  ses.webRequest.onBeforeRequest((details, cb) => {
    const u = details.url
    const local = u.startsWith('file:') || u.startsWith('devtools:') || u.startsWith('data:') || u.startsWith('blob:') ||
      (!!DEV_URL && (u.startsWith('http://localhost') || u.startsWith('http://127.0.0.1') || u.startsWith('ws://localhost') || u.startsWith('ws://127.0.0.1')))
    if (!local) blockedRequests++
    cb({ cancel: !local })
  })
  ses.webRequest.onHeadersReceived((details, cb) => {
    const csp = DEV_URL
      ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:* http://localhost:*; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } })
  })
}

function createWindow(show = true) {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 680, show: false, backgroundColor: '#101E29',
    title: 'Dourado Studio',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      spellcheck: false, devTools: !app.isPackaged
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e, url) => { if (!isTrustedOrigin(url)) e.preventDefault() })
  win.webContents.on('will-attach-webview', (e) => e.preventDefault())
  if (show) win.once('ready-to-show', () => win?.show())
  if (DEV_URL) void win.loadURL(DEV_URL)
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  return win
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  hardenSession()
  ctx = new AppContext(app.getPath('userData'), { workersDir: app.isPackaged ? path.join(process.resourcesPath, 'workers') : path.join(app.getAppPath(), 'workers') })
  await ctx.backups.init()
  ctx.store.onChange = () => ctx.backups.notifyChange()
  registerIpc(ctx, isTrustedOrigin)

  if (smokeMode) {
    const out = arg('smoke-out') ?? path.join(app.getPath('userData'), 'smoke.json')
    let result: object
    try {
      const w = createWindow(false)
      result = await runSmoke(smokeMode, ctx, w, () => blockedRequests)
      const shot = arg('shot')
      if (shot) {
        // captura telas-chave para revisão visual (somente em modo de teste)
        const [ww, hh] = (arg('shot-size') ?? '1366x768').split('x').map(Number)
        w.setContentSize(ww, hh)
        const errors: string[] = []
        w.webContents.on('console-message', (e: any) => { if (e.level === 'error') errors.push(e.message) })
        const pages = await w.webContents.executeJavaScript("[...document.querySelectorAll('nav .nav:not(.future)')].map((b) => b.title.split(' (')[0])") as string[]
        for (let i = 0; i < pages.length; i++) {
          await w.webContents.executeJavaScript(`document.querySelectorAll('nav .nav:not(.future)')[${i}].click()`)
          await new Promise((r) => setTimeout(r, 700))
          writeFileSync(path.join(shot, `${String(i + 1).padStart(2, '0')}-${pages[i].normalize('NFD').replace(/[^A-Za-z0-9]+/g, '_')}-${ww}.png`), (await w.webContents.capturePage()).toPNG())
        }
        writeFileSync(path.join(shot, 'console-errors.json'), JSON.stringify(errors, null, 2))
      }
    } catch (e) {
      result = { ok: false, error: String((e as Error).stack ?? e) }
    }
    writeFileSync(out, JSON.stringify(result, null, 2))
    ctx.close()
    app.exit(0)
    return
  }

  ctx.backups.start()
  createWindow()
})

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
app.on('window-all-closed', () => { ctx?.close(); app.quit() })
app.on('web-contents-created', (_e, wc) => { wc.on('will-redirect', (ev, url) => { if (!isTrustedOrigin(url)) ev.preventDefault() }) })
