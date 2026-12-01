import { useEffect, useState } from 'react'
import { PLATFORMS, PLATFORM_LABEL, OWNERSHIP, OWNERSHIP_LABEL, type Project, type Profile } from '../../../shared/contracts'
import { call, useData, useToast, Icon, Modal, splitList } from '../lib'
import type { Nav } from '../App'

export function Channels({ nav, projectId }: { nav: Nav; projectId?: string }) {
  const toast = useToast()
  const [showArchived, setShowArchived] = useState(false)
  const projects = useData(() => call('listProjects', true), [])
  const visible = (projects.data ?? []).filter((p) => showArchived || !p.archived)
  const [sel, setSel] = useState<string | undefined>(projectId)
  useEffect(() => { if (projectId) setSel(projectId) }, [projectId])
  useEffect(() => { if (!sel && visible[0]) setSel(visible[0].id) }, [visible, sel])
  const project = projects.data?.find((p) => p.id === sel)
  const profiles = useData(() => (sel ? call('listProfiles', sel) : Promise.resolve([] as Profile[])), [sel])
  const [editing, setEditing] = useState<Project | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Project | null>(null)

  return (
    <>
      <div className="page-head">
        <div><h1>Canais e perfis</h1><p>Projetos, perfis próprios, concorrentes e referências. Cadastro por link, sem inventar IDs.</p></div>
        <div className="row">
          <label className="row small muted"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Mostrar arquivados</label>
          <button className="btn primary" onClick={() => setEditing('new')}><Icon name="plus" size={16} /> Novo projeto</button>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {visible.map((p) => (
          <button key={p.id} role="tab" aria-selected={sel === p.id} className={`tab ${sel === p.id ? 'active' : ''}`} onClick={() => setSel(p.id)}>
            {p.name}{p.archived ? ' (arquivado)' : ''}
          </button>
        ))}
      </div>
      {!project && <div className="empty"><strong>Nenhum projeto</strong>Crie o primeiro projeto para cadastrar perfis.</div>}
      {project && (
        <div className="grid split">
          <div className="stack">
            <AddProfile project={project} onAdded={() => { profiles.reload(); toast('Perfil cadastrado.', 'ok') }} />
            <ProfileTable profiles={profiles.data ?? []} reload={profiles.reload} />
          </div>
          <aside className="card stack small">
            <div className="row between"><h2>{project.name}</h2><button className="icon-btn" onClick={() => setEditing(project)} aria-label="Editar projeto"><Icon name="edit" /></button></div>
            <Info k="Idioma" v={project.language} />
            <Info k="Nicho" v={project.niche} />
            <Info k="Estilo" v={project.style} />
            <Info k="Plataformas" v={project.platforms.map((p) => PLATFORM_LABEL[p]).join(', ')} />
            <Info k="Formatos" v={project.formats.join(', ')} />
            <Info k="Palavras-chave" v={project.keywords.join(', ')} />
            <Info k="Países" v={project.countries.join(', ')} />
            <Info k="Público" v={project.audience} />
            <Info k="Metas" v={project.goals} />
            <Info k="Frequência" v={project.frequency} />
            <Info k="Exclusões" v={project.exclusions.join(', ')} />
            {project.notes && <div className="card" style={{ background: 'var(--ocean)' }}>{project.notes}</div>}
            <hr />
            <div className="row wrap">
              <button className="btn" onClick={() => nav({ page: 'episodes', projectId: project.id })}><Icon name="film" size={16} /> Episódios</button>
              <button className="btn" onClick={async () => {
                try { await call('setProjectArchived', project.id, !project.archived); projects.reload(); toast(project.archived ? 'Projeto reativado.' : 'Projeto arquivado.', 'ok') } catch (e: any) { toast(e.message, 'err') }
              }}><Icon name="archive" size={16} /> {project.archived ? 'Reativar' : 'Arquivar'}</button>
              <button className="btn danger" onClick={() => setDeleting(project)}><Icon name="trash" size={16} /> Excluir</button>
            </div>
          </aside>
        </div>
      )}
      {editing && <ProjectForm project={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(p) => { setEditing(null); projects.reload(); setSel(p.id); toast('Projeto salvo.', 'ok') }} />}
      {deleting && <DeleteProject project={deleting} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); setSel(undefined); projects.reload(); toast('Projeto excluído. Um backup automático foi agendado.', 'ok') }} />}
    </>
  )
}

const Info = ({ k, v }: { k: string; v: string }) => (
  <div><div className="muted xs">{k}</div><div>{v || <span className="muted">—</span>}</div></div>
)

function AddProfile({ project, onAdded }: { project: Project; onAdded: () => void }) {
  const [mode, setMode] = useState<'url' | 'manual'>('url')
  const [url, setUrl] = useState('')
  const [platform, setPlatform] = useState<(typeof PLATFORMS)[number]>(project.platforms[0] ?? 'youtube')
  const [handle, setHandle] = useState('')
  const [ownership, setOwnership] = useState<(typeof OWNERSHIP)[number]>('competitor')
  const [name, setName] = useState('')
  const [preview, setPreview] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (mode !== 'url' || !url.trim()) { setPreview(null); return }
    const t = setTimeout(() => call('parseUrl', url).then(setPreview).catch(() => setPreview(null)), 150)
    return () => clearTimeout(t)
  }, [url, mode])

  const submit = async () => {
    setErr(null)
    try {
      if (mode === 'url') await call('addProfileByUrl', { projectId: project.id, url, ownership, displayName: name })
      else await call('addProfileManual', { projectId: project.id, platform, handle, ownership, displayName: name })
      setUrl(''); setHandle(''); setName(''); onAdded()
    } catch (e: any) { setErr(e.message) }
  }

  return (
    <section className="card stack">
      <div className="row between">
        <h2>Adicionar perfil</h2>
        <div className="row small">
          <button className={`btn ${mode === 'url' ? '' : 'ghost'}`} onClick={() => setMode('url')}>Por link</button>
          <button className={`btn ${mode === 'manual' ? '' : 'ghost'}`} onClick={() => setMode('manual')}>Manual</button>
        </div>
      </div>
      <div className="form-grid">
        {mode === 'url' ? (
          <label className="field full">Link do canal, perfil, playlist ou vídeo
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/@canal" onKeyDown={(e) => e.key === 'Enter' && submit()} />
          </label>
        ) : (
          <>
            <label className="field">Plataforma
              <select className="input" value={platform} onChange={(e) => setPlatform(e.target.value as any)}>
                {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
              </select>
            </label>
            <label className="field">@usuário / identificador
              <input className="input" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@perfil" />
            </label>
          </>
        )}
        <label className="field">Tipo
          <select className="input" value={ownership} onChange={(e) => setOwnership(e.target.value as any)}>
            {OWNERSHIP.map((o) => <option key={o} value={o}>{OWNERSHIP_LABEL[o]}</option>)}
          </select>
        </label>
        <label className="field">Nome de exibição (opcional)
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      {mode === 'url' && preview && (
        preview.ok
          ? <div className="small row wrap"><span className="tag ok">Válido</span> {PLATFORM_LABEL[preview.value.platform as keyof typeof PLATFORM_LABEL]} · {preview.value.kind} · <span className="mono">{preview.value.externalId}</span>
            {preview.value.needsResolution && <span className="tag">ID definitivo será resolvido via API oficial (Fase 3)</span>}</div>
          : <div className="error-text">{preview.error}</div>
      )}
      {err && <div className="error-text">{err}</div>}
      <div className="row between">
        <span className="hint">Plataformas habilitadas neste projeto: {project.platforms.map((p) => PLATFORM_LABEL[p]).join(', ') || 'nenhuma'}</span>
        <button className="btn primary" onClick={submit} disabled={mode === 'url' ? !url.trim() : !handle.trim()}>Adicionar</button>
      </div>
    </section>
  )
}

function ProfileTable({ profiles, reload }: { profiles: Profile[]; reload: () => void }) {
  const toast = useToast()
  if (!profiles.length) return <div className="empty"><strong>Nenhum perfil cadastrado</strong>Cole o link de um canal próprio ou concorrente acima.</div>
  return (
    <section className="card">
      <table className="table">
        <thead><tr><th>Plataforma</th><th>Perfil</th><th>Tipo</th><th>Origem</th><th /></tr></thead>
        <tbody>
          {profiles.map((p) => (
            <tr key={p.id}>
              <td>{PLATFORM_LABEL[p.platform]}</td>
              <td>
                <div>{p.displayName || p.externalId}</div>
                <div className="mono muted ellipsis" title={p.url}>{p.url || p.externalId}</div>
              </td>
              <td>
                <select className="input" style={{ width: 130 }} value={p.ownership} aria-label="Tipo de perfil"
                  onChange={async (e) => { try { await call('updateProfile', { id: p.id, ownership: e.target.value }); reload() } catch (er: any) { toast(er.message, 'err') } }}>
                  {OWNERSHIP.map((o) => <option key={o} value={o}>{OWNERSHIP_LABEL[o]}</option>)}
                </select>
              </td>
              <td><span className="tag">{p.source === 'url' ? 'link' : 'manual'}</span>{p.needsResolution && <div className="xs muted" style={{ marginTop: 4 }}>ID a resolver</div>}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                {p.url && <button className="icon-btn" title="Abrir no navegador" onClick={() => call('openProfileUrl', p.url).catch((e) => toast(e.message, 'err'))}><Icon name="link" /></button>}
                <button className="icon-btn" title="Remover perfil" onClick={async () => {
                  if (!confirm(`Remover o perfil ${p.displayName || p.externalId}?`)) return
                  try { await call('deleteProfile', p.id); reload(); toast('Perfil removido.', 'ok') } catch (e: any) { toast(e.message, 'err') }
                }}><Icon name="trash" /></button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function ProjectForm({ project, onClose, onSaved }: { project: Project | null; onClose: () => void; onSaved: (p: Project) => void }) {
  const [f, setF] = useState({
    name: project?.name ?? '', language: project?.language ?? 'pt-BR', niche: project?.niche ?? '', style: project?.style ?? '',
    platforms: project?.platforms ?? ['youtube'], keywords: project?.keywords.join(', ') ?? '', countries: project?.countries.join(', ') ?? '',
    formats: project?.formats.join(', ') ?? '', audience: project?.audience ?? '', goals: project?.goals ?? '', frequency: project?.frequency ?? '',
    exclusions: project?.exclusions.join(', ') ?? '', notes: project?.notes ?? ''
  })
  const [err, setErr] = useState<string | null>(null)
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    const payload = { ...f, keywords: splitList(f.keywords), countries: splitList(f.countries), formats: splitList(f.formats), exclusions: splitList(f.exclusions) }
    try { onSaved(project ? await call('updateProject', { id: project.id, ...payload }) : await call('createProject', payload)) } catch (e: any) { setErr(e.message) }
  }
  return (
    <Modal title={project ? `Editar ${project.name}` : 'Novo projeto'} onClose={onClose}
      actions={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={save}>Salvar</button></>}>
      <div className="form-grid">
        <label className="field">Nome<input className="input" value={f.name} onChange={set('name')} autoFocus /></label>
        <label className="field">Idioma do conteúdo<input className="input" value={f.language} onChange={set('language')} placeholder="pt-BR, de…" /></label>
        <label className="field">Nicho<input className="input" value={f.niche} onChange={set('niche')} /></label>
        <label className="field">Estilo<input className="input" value={f.style} onChange={set('style')} /></label>
        <div className="field full"><span className="muted small">Plataformas</span>
          <div className="row wrap">
            {PLATFORMS.map((p) => (
              <label key={p} className="row small"><input type="checkbox" checked={f.platforms.includes(p)}
                onChange={(e) => setF({ ...f, platforms: e.target.checked ? [...f.platforms, p] : f.platforms.filter((x) => x !== p) })} /> {PLATFORM_LABEL[p]}</label>
            ))}
          </div>
        </div>
        <label className="field">Palavras-chave (vírgula)<input className="input" value={f.keywords} onChange={set('keywords')} /></label>
        <label className="field">Países (vírgula)<input className="input" value={f.countries} onChange={set('countries')} /></label>
        <label className="field">Formatos (vírgula)<input className="input" value={f.formats} onChange={set('formats')} /></label>
        <label className="field">Frequência<input className="input" value={f.frequency} onChange={set('frequency')} placeholder="ex.: 3 shorts/semana" /></label>
        <label className="field">Público<input className="input" value={f.audience} onChange={set('audience')} /></label>
        <label className="field">Exclusões (vírgula)<input className="input" value={f.exclusions} onChange={set('exclusions')} /></label>
        <label className="field full">Metas<input className="input" value={f.goals} onChange={set('goals')} /></label>
        <label className="field full">Notas<textarea className="input" value={f.notes} onChange={set('notes')} /></label>
      </div>
      {err && <div className="error-text" style={{ marginTop: 12 }}>{err}</div>}
    </Modal>
  )
}

function DeleteProject({ project, onClose, onDone }: { project: Project; onClose: () => void; onDone: () => void }) {
  const [txt, setTxt] = useState('')
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal title="Excluir projeto" onClose={onClose}
      actions={<><button className="btn ghost" onClick={onClose}>Cancelar</button>
        <button className="btn danger" disabled={txt !== project.name} onClick={async () => { try { await call('deleteProject', project.id, txt); onDone() } catch (e: any) { setErr(e.message) } }}>Excluir definitivamente</button></>}>
      <p>Isto remove do banco o projeto <b>{project.name}</b>, seus perfis, episódios e vínculos de arquivos. Os arquivos no disco não são tocados. Prefira <b>Arquivar</b> se quiser apenas ocultar.</p>
      <p className="small muted">Você ainda poderá recuperar pelo último backup. Digite o nome do projeto para confirmar:</p>
      <input className="input" value={txt} onChange={(e) => setTxt(e.target.value)} autoFocus />
      {err && <div className="error-text">{err}</div>}
    </Modal>
  )
}
