import { useEffect, useRef, useState } from 'react'
import { Icon, call, useData } from './lib'
import { Dashboard } from './pages/Dashboard'
import { Channels } from './pages/Channels'
import { Episodes } from './pages/Episodes'
import { SettingsPage } from './pages/Settings'
import { BackupsPage } from './pages/Backups'
import { AuditPage } from './pages/Audit'
import { SearchPalette } from './components/SearchPalette'
import { MaiaPanel } from './components/MaiaPanel'
import { NotImplemented } from './pages/NotImplemented'
import { IdeasPage } from './pages/Ideas'
import { PromptsPage } from './pages/Prompts'
import { MediaPage, useJobs } from './pages/Media'
import { ThumbnailsPage } from './pages/Thumbnails'
import { CalendarPage } from './pages/Calendar'

export type Route = { page: string; projectId?: string; episodeId?: string }
export type Nav = (r: Route) => void

const NAV: { id: string; label: string; icon: string; phase?: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'home' },
  { id: 'channels', label: 'Canais e perfis', icon: 'channels' },
  { id: 'episodes', label: 'Episódios', icon: 'film' },
  { id: 'ideas', label: 'Ideias e roteiros', icon: 'list' },
  { id: 'media', label: 'Mídia e legendas', icon: 'layers' },
  { id: 'thumbs', label: 'Thumbnail Studio', icon: 'image' },
  { id: 'calendar', label: 'Calendário', icon: 'calendar' },
  { id: 'prompts', label: 'Prompts e skills', icon: 'spark' },
  { id: 'backups', label: 'Backups', icon: 'cloud' },
  { id: 'audit', label: 'Auditoria', icon: 'shield' },
  { id: 'settings', label: 'Configurações', icon: 'cog' }
]
export const FUTURE: { id: string; label: string; icon: string; phase: string; what: string }[] = [
  { id: 'radar', label: 'Radar e concorrentes', icon: 'radar', phase: 'F3', what: 'Pesquisa via API oficial do YouTube com quotas, snapshots e amostra declarada.' },
  { id: 'monet', label: 'Monetização', icon: 'coin', phase: 'F3', what: 'Elegibilidade por plataforma com regras oficiais datadas e entrada manual.' },
  { id: 'costs', label: 'Custos', icon: 'receipt', phase: 'F4', what: 'Custos de API, produção e receitas, com teto zero para chamadas pagas.' },
  { id: 'notifications', label: 'Notificações', icon: 'bell', phase: 'F4', what: 'Central de alertas, relatório diário e notificações do Windows.' }
]

const ls = { get: (k: string, d: string) => { try { return localStorage.getItem(k) ?? d } catch { return d } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* opcional */ } } }

export function App() {
  const [route, setRoute] = useState<Route>({ page: 'dashboard' })
  const [collapsed, setCollapsed] = useState(ls.get('sidebar', '0') === '1')
  const [maiaOpen, setMaiaOpen] = useState(ls.get('maia', '1') === '1')
  const [maiaWidth, setMaiaWidth] = useState(Number(ls.get('maiaW', '340')))
  const [palette, setPalette] = useState(false)
  const info = useData(() => call('appInfo'), [route.page])
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => ls.set('sidebar', collapsed ? '1' : '0'), [collapsed])
  useEffect(() => ls.set('maia', maiaOpen ? '1' : '0'), [maiaOpen])
  useEffect(() => ls.set('maiaW', String(maiaWidth)), [maiaWidth])
  useEffect(() => { mainRef.current?.scrollTo(0, 0) }, [route.page])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!e.ctrlKey) return
      const key = e.key.toLowerCase()
      if (key === 'k') { e.preventDefault(); setPalette(true) }
      else if (key === 'b') { e.preventDefault(); setCollapsed((c) => !c) }
      else if (key === 'm') { e.preventDefault(); setMaiaOpen((c) => !c) }
      else if (/^[1-9]$/.test(key)) { e.preventDefault(); setRoute({ page: NAV[Number(key) - 1].id }) }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  const page = (() => {
    switch (route.page) {
      case 'dashboard': return <Dashboard nav={setRoute} />
      case 'channels': return <Channels nav={setRoute} projectId={route.projectId} />
      case 'episodes': return <Episodes nav={setRoute} projectId={route.projectId} episodeId={route.episodeId} />
      case 'ideas': return <IdeasPage nav={setRoute} />
      case 'media': return <MediaPage />
      case 'thumbs': return <ThumbnailsPage />
      case 'calendar': return <CalendarPage />
      case 'prompts': return <PromptsPage />
      case 'settings': return <SettingsPage />
      case 'backups': return <BackupsPage />
      case 'audit': return <AuditPage />
      default: {
        const f = FUTURE.find((x) => x.id === route.page)
        return f ? <NotImplemented {...f} /> : <Dashboard nav={setRoute} />
      }
    }
  })()

  return (
    <div className="app">
      <header className="topbar">
        <button className="icon-btn" onClick={() => setCollapsed(!collapsed)} aria-label="Recolher menu (Ctrl+B)" title="Recolher menu (Ctrl+B)"><Icon name="menu" /></button>
        <div className="brand"><span className="mark">◈</span> Dourado Studio <small>MAIA</small></div>
        <div className="searchbox" onClick={() => setPalette(true)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setPalette(true)} aria-label="Busca global">
          <Icon name="search" size={16} /> <span>Buscar projetos, perfis, episódios, arquivos…</span> <span style={{ marginLeft: 'auto' }} className="kbd">Ctrl K</span>
        </div>
        <span className="status-pill" title="Esta versão não faz nenhuma chamada de rede. Integrações online chegam na Fase 3.">
          <span className="dot" /> Modo local (offline)
        </span>
        {info.data?.backupError
          ? <span className="status-pill" title={info.data.backupError}><span className="dot err" /> Backup com falha</span>
          : <span className="status-pill"><span className="dot ok" /> Backup ativo</span>}
        <JobsPill onClick={() => setRoute({ page: 'media' })} />
        <button className={`icon-btn`} onClick={() => setMaiaOpen(!maiaOpen)} aria-label="Painel MAIA (Ctrl+M)" title="Painel MAIA (Ctrl+M)"><Icon name="chat" /></button>
      </header>
      <div className="body">
        <nav className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Navegação principal">
          {NAV.map((n, i) => (
            <button key={n.id} className={`nav ${route.page === n.id ? 'active' : ''}`} onClick={() => setRoute({ page: n.id })} title={i < 9 ? `${n.label} (Ctrl+${i + 1})` : n.label} aria-current={route.page === n.id ? 'page' : undefined}>
              <Icon name={n.icon} /> <span className="label">{n.label}</span>
            </button>
          ))}
          <div className="group">Próximas fases</div>
          {FUTURE.map((n) => (
            <button key={n.id} className={`nav future ${route.page === n.id ? 'active' : ''}`} onClick={() => setRoute({ page: n.id })} title={`${n.label} — não implementado (${n.phase})`}>
              <Icon name={n.icon} /> <span className="label">{n.label}</span> <span className="phase">{n.phase}</span>
            </button>
          ))}
          <div className="spacer" />
          <div className="fret" aria-hidden="true" style={{ margin: '8px 10px' }} />
        </nav>
        <main className="main" ref={mainRef}>{page}</main>
        {maiaOpen && <MaiaPanel width={maiaWidth} setWidth={setMaiaWidth} onClose={() => setMaiaOpen(false)} />}
      </div>
      {palette && <SearchPalette onClose={() => setPalette(false)} nav={(r) => { setRoute(r); setPalette(false) }} />}
    </div>
  )
}

function JobsPill({ onClick }: { onClick: () => void }) {
  const jobs = useJobs()
  const active = jobs.filter((j) => j.status === 'running' || j.status === 'queued')
  if (!active.length) return null
  const run = active.find((j) => j.status === 'running')
  return <button className="status-pill jobs-pill" onClick={onClick} title="Ver fila de tarefas"><span className="dot" /> {active.length} tarefa(s){run ? ` · ${Math.round((run.progress ?? 0) * 100)}%` : ''}</button>
}
