import { useMemo, useState } from 'react'
import { call, useData, useToast, Modal } from '../lib'

const STATUS_LABEL: Record<string, string> = { planejada: 'Planejada', pacote_pronto: 'Pacote pronto', publicada_manual: 'Publicada', cancelada: 'Cancelada' }
const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function CalendarPage() {
  const toast = useToast()
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const settings = useData(() => call('getSettings'), [])
  const tz = settings.data?.timezone ?? 'America/Sao_Paulo'
  const pubs = useData(() => call('listPublications'), [])
  const episodes = useData(() => call('listEpisodes'), [])
  const profiles = useData(() => call('listProfiles'), [])
  const [form, setForm] = useState<{ date: string } | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  const days = useMemo(() => {
    const start = new Date(month); start.setDate(1 - start.getDay())
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d })
  }, [month])
  const byDay = useMemo(() => {
    const m: Record<string, { pubs: any[]; due: any[] }> = {}
    const get = (k: string) => (m[k] ??= { pubs: [], due: [] })
    pubs.data?.forEach((p) => get(p.local.slice(0, 10)).pubs.push(p))
    episodes.data?.forEach((e) => e.dueDate && get(e.dueDate).due.push(e))
    return m
  }, [pubs.data, episodes.data])
  const reload = () => { pubs.reload(); episodes.reload() }
  const sel = pubs.data?.find((p) => p.id === open)

  return (
    <>
      <div className="page-head">
        <div><h1>Calendário</h1><p>Publicações planejadas (fuso {tz}) e prazos de episódios. Publicar continua manual: o app gera o pacote.</p></div>
        <div className="row">
          <button className="btn ghost" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Mês anterior">‹</button>
          <b style={{ minWidth: 150, textAlign: 'center' }}>{month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b>
          <button className="btn ghost" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Próximo mês">›</button>
          <button className="btn primary" onClick={() => setForm({ date: ymd(new Date()) })}>Agendar</button>
        </div>
      </div>
      <div className="cal">
        {WEEK.map((w) => <div key={w} className="dow">{w}</div>)}
        {days.map((d) => {
          const k = ymd(d), cell = byDay[k]
          return (
            <div key={k} className={`day ${d.getMonth() !== month.getMonth() ? "other" : ""} ${k === ymd(new Date()) ? 'today' : ''}`} onDoubleClick={() => setForm({ date: k })} title="Duplo clique para agendar">
              <div className="xs">{d.getDate()}</div>
              {cell?.pubs.map((p) => <button key={p.id} className={`ev ${p.status === "publicada_manual" ? "done" : ""}`} onClick={() => setOpen(p.id)}>{p.local.slice(11, 16)} {p.platform} · {p.episodeTitle}</button>)}
              {cell?.due.map((e) => <div key={e.id} className="ev due">Prazo: {e.title}</div>)}
            </div>
          )
        })}
      </div>
      {form && <ScheduleForm date={form.date} tz={tz} episodes={episodes.data ?? []} profiles={profiles.data ?? []} onClose={() => setForm(null)} onDone={() => { setForm(null); reload() }} />}
      {sel && <Modal title={`${sel.episodeTitle} · ${sel.platform}`} onClose={() => setOpen(null)} actions={<button className="btn" onClick={() => setOpen(null)}>Fechar</button>}>
        <div className="stack small">
          <div>{sel.local.replace('T', ' ')} ({sel.timezone}) · {sel.projectName}</div>
          <div>Status: <b>{STATUS_LABEL[sel.status]}</b></div>
          {sel.notes && <div className="muted">{sel.notes}</div>}
          {sel.packagePath && <button className="btn ghost" onClick={() => call('openPath', sel.packagePath!)}>Abrir pacote</button>}
          <div className="row wrap">
            <button className="btn primary" onClick={async () => {
              try { const r = await call('buildPackage', sel.id, false); toast(r.warnings.length ? 'Pacote gerado com avisos: ' + r.warnings.join(' ') : 'Pacote gerado.', r.warnings.length ? 'info' : 'ok'); pubs.reload() } catch (e: any) { toast(e.message, 'err') }
            }}>Gerar pacote</button>
            {(['planejada', 'publicada_manual', 'cancelada'] as const).filter((s) => s !== sel.status).map((s) => (
              <button key={s} className="btn" onClick={async () => {
                const url = s === 'publicada_manual' ? (prompt('Link da publicação (opcional):') ?? undefined) || undefined : undefined
                try { await call('setPublicationStatus', sel.id, s, url); reload() } catch (e: any) { toast(e.message, 'err') }
              }}>Marcar {STATUS_LABEL[s].toLowerCase()}</button>
            ))}
            <button className="btn danger" onClick={async () => { if (!confirm('Remover este agendamento?')) return; await call('deletePublication', sel.id); setOpen(null); reload() }}>Remover</button>
          </div>
        </div>
      </Modal>}
    </>
  )
}

function ScheduleForm({ date, tz, episodes, profiles, onClose, onDone }: { date: string; tz: string; episodes: any[]; profiles: any[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [episodeId, setEpisodeId] = useState(episodes[0]?.id ?? '')
  const [platform, setPlatform] = useState<'youtube' | 'instagram' | 'tiktok' | 'kwai'>('youtube')
  const [profileId, setProfileId] = useState('')
  const [local, setLocal] = useState(`${date}T18:00`)
  const [notes, setNotes] = useState('')
  const ep = episodes.find((e) => e.id === episodeId)
  const own = profiles.filter((p) => p.platform === platform && p.ownership === 'own' && (!ep || p.projectId === ep.projectId))
  const submit = async () => {
    try { await call('schedulePublication', { episodeId, profileId: profileId || null, platform, local, timezone: tz, notes }); toast('Agendado.', 'ok'); onDone() } catch (e: any) { toast(e.message, 'err') }
  }
  return (
    <Modal title="Agendar publicação" onClose={onClose} actions={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!episodeId} onClick={submit}>Agendar</button></>}>
      <div className="stack small">
        {!episodes.length && <div className="error-text">Crie um episódio primeiro.</div>}
        <label className="field">Episódio<select className="input" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)}>{episodes.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
        <label className="field">Plataforma<select className="input" value={platform} onChange={(e) => { setPlatform(e.target.value as any); setProfileId('') }}>{['youtube', 'instagram', 'tiktok', 'kwai'].map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="field">Perfil próprio<select className="input" value={profileId} onChange={(e) => setProfileId(e.target.value)}><option value="">(não definido)</option>{own.map((p) => <option key={p.id} value={p.id}>{p.displayName || p.externalId}</option>)}</select></label>
        <label className="field">Data e hora ({tz})<input className="input" type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} /></label>
        <label className="field">Notas<textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      </div>
    </Modal>
  )
}
