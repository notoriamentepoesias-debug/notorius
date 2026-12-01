import { useEffect, useState } from 'react'
import { EPISODE_STATUS, STATUS_LABEL, type Episode, type Project } from '../../../shared/contracts'
import { call, useData, useToast, Icon, Modal, fmtDay, fmtDate, fmtBytes } from '../lib'
import type { Nav } from '../App'
import { ScriptEditor } from '../components/ScriptEditor'
import { MetadataEditor } from '../components/MetadataEditor'

type Status = (typeof EPISODE_STATUS)[number]

export function Episodes({ projectId, episodeId }: { nav: Nav; projectId?: string; episodeId?: string }) {
  const toast = useToast()
  const projects = useData(() => call('listProjects'), [])
  const [pid, setPid] = useState<string>(projectId ?? '')
  useEffect(() => { if (projectId) setPid(projectId) }, [projectId])
  const eps = useData(() => call('listEpisodes', pid || undefined), [pid])
  const [view, setView] = useState<'kanban' | 'list'>('kanban')
  const [filter, setFilter] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(episodeId ?? null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  useEffect(() => { if (episodeId) setOpen(episodeId) }, [episodeId])

  const pname = (id: string) => projects.data?.find((p) => p.id === id)?.name ?? '—'
  const f = filter.trim().toLowerCase()
  const list = (eps.data ?? []).filter((e) => (!f || e.title.toLowerCase().includes(f) || e.summary.toLowerCase().includes(f)))
  const cols = EPISODE_STATUS.filter((s) => showArchived || s !== 'arquivado')

  const move = async (id: string, status: Status) => {
    try { await call('updateEpisode', { id, status }); eps.reload() } catch (e: any) { toast(e.message, 'err') }
  }

  return (
    <>
      <div className="page-head">
        <div><h1>Episódios</h1><p>Do roteiro à publicação. Arraste os cartões entre colunas para mudar o status.</p></div>
        <button className="btn primary" onClick={() => setCreating(true)} disabled={!projects.data?.length}><Icon name="plus" size={16} /> Novo episódio</button>
      </div>
      <div className="row wrap" style={{ marginBottom: 16 }}>
        <select className="input" style={{ width: 200 }} value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Filtrar por projeto">
          <option value="">Todos os projetos</option>
          {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <input className="input" style={{ width: 260 }} placeholder="Filtrar por título ou resumo" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label className="row small muted"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Arquivados</label>
        <div style={{ marginLeft: 'auto' }} className="row">
          <button className={`btn ${view === 'kanban' ? '' : 'ghost'}`} onClick={() => setView('kanban')}>Kanban</button>
          <button className={`btn ${view === 'list' ? '' : 'ghost'}`} onClick={() => setView('list')}>Lista</button>
        </div>
      </div>
      {eps.error && <div className="error-text">{eps.error}</div>}
      {eps.data && eps.data.length === 0 && (
        <div className="empty"><strong>Nenhum episódio ainda</strong>Crie o primeiro episódio para acompanhar roteiro, arquivos e checklist.</div>
      )}
      {!!eps.data?.length && view === 'kanban' && (
        <div className="kanban">
          {cols.map((s) => {
            const items = list.filter((e) => e.status === s)
            return (
              <div key={s} className={`col ${dragOver === s ? 'drop' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDragOver(s) }} onDragLeave={() => setDragOver(null)}
                onDrop={(e) => { setDragOver(null); const id = e.dataTransfer.getData('text/plain'); if (id) void move(id, s) }}>
                <div className="col-head"><span>{STATUS_LABEL[s]}</span><span>{items.length}</span></div>
                {items.map((e) => (
                  <button key={e.id} className="ep" draggable onDragStart={(ev) => ev.dataTransfer.setData('text/plain', e.id)} onClick={() => setOpen(e.id)}>
                    <div className="t">{e.title}</div>
                    <div className="row wrap xs muted">
                      {!pid && <span className="tag">{pname(e.projectId)}</span>}
                      {e.dueDate && <span><Icon name="calendar" size={12} /> {fmtDay(e.dueDate)}</span>}
                      <span>{e.checklist.filter((c) => c.done).length}/{e.checklist.length}</span>
                    </div>
                  </button>
                ))}
              </div>
            )
          })}
        </div>
      )}
      {!!eps.data?.length && view === 'list' && (
        <section className="card">
          <table className="table">
            <thead><tr><th>Título</th><th>Projeto</th><th>Status</th><th>Prazo</th><th>Versão</th><th>Atualizado</th></tr></thead>
            <tbody>
              {list.filter((e) => showArchived || e.status !== 'arquivado').map((e) => (
                <tr key={e.id} onClick={() => setOpen(e.id)} style={{ cursor: 'pointer' }}>
                  <td>{e.title}</td><td>{pname(e.projectId)}</td><td><span className="tag bronze">{STATUS_LABEL[e.status]}</span></td>
                  <td>{fmtDay(e.dueDate)}</td><td>v{e.version}</td><td className="muted">{fmtDate(e.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {creating && projects.data && <NewEpisode projects={projects.data} defaultProject={pid} onClose={() => setCreating(false)} onCreated={(e) => { setCreating(false); eps.reload(); setOpen(e.id); toast('Episódio criado.', 'ok') }} />}
      {open && <EpisodeDetail id={open} onClose={() => { setOpen(null); eps.reload() }} />}
    </>
  )
}

function NewEpisode({ projects, defaultProject, onClose, onCreated }: { projects: Project[]; defaultProject: string; onClose: () => void; onCreated: (e: Episode) => void }) {
  const [projectId, setProjectId] = useState(defaultProject || projects[0]?.id)
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const save = async () => {
    try { onCreated(await call('createEpisode', { projectId, title, summary, dueDate: dueDate || null })) } catch (e: any) { setErr(e.message) }
  }
  return (
    <Modal title="Novo episódio" onClose={onClose} actions={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={save} disabled={!title.trim()}>Criar</button></>}>
      <div className="form-grid">
        <label className="field">Projeto
          <select className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">Prazo (opcional)<input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
        <label className="field full">Título<input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></label>
        <label className="field full">Resumo / ideia<textarea className="input" value={summary} onChange={(e) => setSummary(e.target.value)} /></label>
      </div>
      {err && <div className="error-text">{err}</div>}
    </Modal>
  )
}

const ROLE = ['video', 'audio', 'roteiro', 'thumbnail', 'legenda', 'projeto', 'outro']
const ORIGIN: Record<string, string> = { proprio: 'Próprio', licenciado: 'Licenciado', terceiro_autorizado: 'Terceiro autorizado', desconhecido: 'Origem desconhecida' }
const FIELD_LABEL: Record<string, string> = { criado: 'Criado', title: 'Título', status: 'Status', summary: 'Resumo', dueDate: 'Prazo', hours: 'Horas', cost: 'Custo' }

function EpisodeDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const toast = useToast()
  const ep = useData(() => call('listEpisodes').then((l) => l.find((e) => e.id === id) ?? null), [id])
  const assets = useData(() => call('listAssets', id), [id])
  const hist = useData(() => call('episodeHistory', id), [id])
  const [tab, setTab] = useState<'dados' | 'roteiro' | 'metadados' | 'arquivos' | 'historico'>('dados')
  const projects = useData(() => call('listProjects', true), [])
  const [form, setForm] = useState<Episode | null>(null)
  const [newItem, setNewItem] = useState('')
  const [role, setRole] = useState('video')
  const [origin, setOrigin] = useState('proprio')
  const [verify, setVerify] = useState<Record<string, string>>({})
  useEffect(() => { if (ep.data) setForm(ep.data) }, [ep.data])

  if (!form) return <Modal title="Episódio" onClose={onClose}><div className="muted">{ep.error ?? (ep.data === null ? 'Carregando…' : 'Episódio não encontrado.')}</div></Modal>

  const save = async (patch: Partial<Episode> = {}) => {
    const next = { ...form, ...patch }
    try {
      const r = await call('updateEpisode', { id, title: next.title, status: next.status, summary: next.summary, dueDate: next.dueDate || null, hours: next.hours, cost: next.cost, checklist: next.checklist })
      setForm(r); hist.reload(); toast('Salvo.', 'ok')
    } catch (e: any) { toast(e.message, 'err') }
  }
  const num = (v: string) => (v === '' ? null : Number(v))

  const project = projects.data?.find((p) => p.id === form.projectId)
  return (
    <Modal title={form.title || 'Episódio'} onClose={onClose} wide>
      <div className="row xs muted" style={{ marginTop: -8, marginBottom: 12 }}>v{form.version} · criado {fmtDate(form.createdAt)} · <span className="mono">{form.id.slice(0, 8)}</span></div>
      <div className="tabs">
        {(['dados', 'roteiro', 'metadados', 'arquivos', 'historico'] as const).map((t) => <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>{t === 'dados' ? 'Dados' : t === 'roteiro' ? 'Roteiro' : t === 'metadados' ? 'Metadados' : t === 'arquivos' ? `Arquivos (${assets.data?.length ?? 0})` : 'Histórico'}</button>)}
      </div>
      {tab === 'dados' && (
        <div className="stack">
          <div className="form-grid">
            <label className="field full">Título<input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
            <label className="field">Status
              <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Status })}>
                {EPISODE_STATUS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </label>
            <label className="field">Prazo<input type="date" className="input" value={form.dueDate ?? ''} onChange={(e) => setForm({ ...form, dueDate: e.target.value || null })} /></label>
            <label className="field">Horas trabalhadas<input type="number" min={0} step={0.5} className="input" value={form.hours ?? ''} onChange={(e) => setForm({ ...form, hours: num(e.target.value) })} /></label>
            <label className="field">Custo (R$)<input type="number" min={0} step={0.01} className="input" value={form.cost ?? ''} onChange={(e) => setForm({ ...form, cost: num(e.target.value) })} /></label>
            <label className="field full">Resumo / notas<textarea className="input" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></label>
          </div>
          <div>
            <h3 style={{ marginBottom: 8 }}>Checklist</h3>
            {form.checklist.map((c, i) => (
              <div key={i} className="row small" style={{ padding: '3px 0' }}>
                <input type="checkbox" checked={c.done} onChange={() => save({ checklist: form.checklist.map((x, j) => (j === i ? { ...x, done: !x.done } : x)) })} id={`ck${i}`} />
                <label htmlFor={`ck${i}`} style={{ flex: 1, textDecoration: c.done ? 'line-through' : undefined, color: c.done ? 'var(--muted)' : undefined }}>{c.text}</label>
                <button className="icon-btn" aria-label="Remover item" onClick={() => save({ checklist: form.checklist.filter((_, j) => j !== i) })}><Icon name="x" size={14} /></button>
              </div>
            ))}
            <div className="row" style={{ marginTop: 6 }}>
              <input className="input" placeholder="Novo item" value={newItem} onChange={(e) => setNewItem(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && newItem.trim()) { void save({ checklist: [...form.checklist, { text: newItem.trim(), done: false }] }); setNewItem('') } }} />
            </div>
          </div>
          <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
            <button className="btn danger" onClick={async () => {
              if (!confirm('Excluir este episódio? Os arquivos no disco não são apagados. Para só ocultar, use o status Arquivado.')) return
              try { await call('deleteEpisode', id); toast('Episódio excluído.', 'ok'); onClose() } catch (e: any) { toast(e.message, 'err') }
            }}><Icon name="trash" size={16} /> Excluir</button>
            <div className="row"><button className="btn ghost" onClick={onClose}>Fechar</button><button className="btn primary" onClick={() => save()}>Salvar</button></div>
          </div>
        </div>
      )}
      {tab === 'roteiro' && <ScriptEditor episodeId={id} language={project?.language ?? 'pt-BR'} />}
      {tab === 'metadados' && <MetadataEditor episodeId={id} platforms={project?.platforms ?? []} />}
      {tab === 'arquivos' && (
        <div className="stack">
          <p className="small muted" style={{ margin: 0 }}>Os arquivos são vinculados por caminho e SHA-256. Nada é copiado nem alterado no disco.</p>
          <div className="row wrap">
            <select className="input" style={{ width: 140 }} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Função do arquivo">{ROLE.map((r) => <option key={r}>{r}</option>)}</select>
            <select className="input" style={{ width: 190 }} value={origin} onChange={(e) => setOrigin(e.target.value)} aria-label="Origem/direitos">{Object.entries(ORIGIN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <button className="btn primary" onClick={async () => {
              try { const r = await call('pickAndAddAsset', id, role, origin); if (r.length) { assets.reload(); hist.reload(); toast(`${r.length} arquivo(s) vinculado(s).`, 'ok') } } catch (e: any) { toast(e.message, 'err') }
            }}><Icon name="folder" size={16} /> Vincular arquivos…</button>
            <button className="btn" onClick={async () => {
              try { const r = await call('verifyAssets', id); setVerify(Object.fromEntries(r.map((x) => [x.id, x.status]))); assets.reload() } catch (e: any) { toast(e.message, 'err') }
            }}><Icon name="check" size={16} /> Verificar integridade</button>
          </div>
          {!assets.data?.length ? <div className="empty small"><strong>Nenhum arquivo vinculado</strong>Vincule MP4, roteiro, SRT, thumbnails ou projetos do Blender.</div> : (
            <table className="table">
              <thead><tr><th>Arquivo</th><th>Função</th><th>Tamanho</th><th>Status</th><th /></tr></thead>
              <tbody>
                {assets.data.map((a) => {
                  const v = verify[a.id] ?? (a.missing ? 'missing' : null)
                  return (
                    <tr key={a.id}>
                      <td><div className="mono">{a.path}</div><div className="xs muted">{ORIGIN[a.origin] ?? a.origin} · sha256 {a.sha256?.slice(0, 12)}…</div></td>
                      <td>{a.role}</td><td>{fmtBytes(a.size)}</td>
                      <td>{v === 'ok' ? <span className="tag ok">íntegro</span> : v === 'missing' ? <span className="tag err">ausente</span> : v === 'changed' ? <span className="tag terra">alterado</span> : <span className="tag">não verificado</span>}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="icon-btn" title="Mostrar na pasta" onClick={() => call('showInFolder', a.path).catch((e) => toast(e.message, 'err'))}><Icon name="folder" /></button>
                        <button className="icon-btn" title="Desvincular (não apaga o arquivo)" onClick={async () => { try { await call('unlinkAsset', a.id); assets.reload() } catch (e: any) { toast(e.message, 'err') } }}><Icon name="x" /></button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
      {tab === 'historico' && (
        <table className="table">
          <tbody>
            {hist.data?.map((h, i) => (
              <tr key={i}><td className="muted" style={{ width: 130 }}>{fmtDate(h.at)}</td><td>{FIELD_LABEL[h.field] ?? h.field}</td>
                <td className="small">{h.field === 'status'
                  ? `${h.oldValue ? STATUS_LABEL[h.oldValue as Status] ?? h.oldValue : '—'} → ${STATUS_LABEL[h.newValue as Status] ?? h.newValue}`
                  : <span className="muted">{(h.newValue ?? '—').slice(0, 120)}</span>}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  )
}
