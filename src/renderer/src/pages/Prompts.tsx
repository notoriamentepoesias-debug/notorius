import { useEffect, useState } from 'react'
import { call, useData, useToast, Icon, Modal, fmtDate, fmtBytes, splitList } from '../lib'

const TOOLS = ['geral', 'Claude Code', 'Codex', 'Blender', 'Flow', 'Wan', 'Dreamina', 'MAIA']
type Prompt = Awaited<ReturnType<typeof loadPrompts>>[number]
const loadPrompts = (f: { q?: string; tool?: string; favorite?: boolean }) => call('listPrompts', f)

export function PromptsPage() {
  const [tab, setTab] = useState<'prompts' | 'skills' | 'sons'>('prompts')
  return (
    <>
      <div className="page-head"><div><h1>Prompt Studio</h1><p>Prompts versionados, Skills Vault com aprovação e biblioteca de sons por referência.</p></div></div>
      <div className="tabs">
        <button className={`tab ${tab === 'prompts' ? 'active' : ''}`} onClick={() => setTab('prompts')}>Prompts</button>
        <button className={`tab ${tab === 'skills' ? 'active' : ''}`} onClick={() => setTab('skills')}>Skills Vault</button>
        <button className={`tab ${tab === 'sons' ? 'active' : ''}`} onClick={() => setTab('sons')}>Sons</button>
      </div>
      {tab === 'prompts' && <PromptsTab />}
      {tab === 'skills' && <SkillsTab />}
      {tab === 'sons' && <SoundsTab />}
    </>
  )
}

function PromptsTab() {
  const toast = useToast()
  const [q, setQ] = useState('')
  const [tool, setTool] = useState('')
  const [fav, setFav] = useState(false)
  const prompts = useData(() => loadPrompts({ q, tool: tool || undefined, favorite: fav }), [q, tool, fav])
  const [edit, setEdit] = useState<Prompt | 'new' | null>(null)
  const [use, setUse] = useState<Prompt | null>(null)
  return (
    <div className="stack">
      <div className="row wrap">
        <input className="input" style={{ width: 240 }} placeholder="Buscar prompts" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ width: 160 }} value={tool} onChange={(e) => setTool(e.target.value)} aria-label="Ferramenta"><option value="">Todas as ferramentas</option>{TOOLS.map((t) => <option key={t}>{t}</option>)}</select>
        <label className="row small muted"><input type="checkbox" checked={fav} onChange={(e) => setFav(e.target.checked)} /> Favoritos</label>
        <span style={{ marginLeft: 'auto' }} className="row">
          <button className="btn ghost" onClick={async () => { try { const r = await call('importPrompts'); if (r) { toast(`${r.imported} importados, ${r.skipped} ignorados.`, 'ok'); prompts.reload() } } catch (e: any) { toast(e.message, 'err') } }}>Importar</button>
          <button className="btn ghost" onClick={async () => { const p = await call('exportPrompts', 'json').catch((e) => toast(e.message, 'err')); if (p) toast('Exportado (JSON).', 'ok') }}>Exportar JSON</button>
          <button className="btn ghost" onClick={async () => { const p = await call('exportPrompts', 'md').catch((e) => toast(e.message, 'err')); if (p) toast('Exportado (Markdown).', 'ok') }}>Exportar MD</button>
          <button className="btn primary" onClick={() => setEdit('new')}><Icon name="plus" size={16} /> Novo prompt</button>
        </span>
      </div>
      {!prompts.data?.length ? <div className="empty"><strong>Nenhum prompt</strong>Crie prompts com variáveis como {'{{personagem}}'} e reutilize por canal.</div> : (
        <div className="grid cols-2">
          {prompts.data.map((p) => (
            <section key={p.id} className="card stack small">
              <div className="row between"><h2>{p.favorite ? '★ ' : ''}{p.title}</h2><span className="tag aegean">{p.targetTool}</span></div>
              <div className="muted" style={{ maxHeight: 60, overflow: 'hidden' }}>{p.body}</div>
              <div className="row wrap xs muted">v{p.version} · {p.category}{p.rating ? ` · nota ${p.rating}/5` : ''}{p.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>
              <div className="row"><button className="btn" onClick={() => setUse(p)}>Usar</button><button className="btn ghost" onClick={() => setEdit(p)}>Editar</button></div>
            </section>
          ))}
        </div>
      )}
      {edit && <PromptForm prompt={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); prompts.reload() }} />}
      {use && <UsePrompt prompt={use} onClose={() => { setUse(null); prompts.reload() }} />}
    </div>
  )
}

function PromptForm({ prompt, onClose, onSaved }: { prompt: Prompt | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ title: prompt?.title ?? '', category: prompt?.category ?? 'geral', targetTool: prompt?.targetTool ?? 'geral', tags: prompt?.tags.join(', ') ?? '', body: prompt?.body ?? '', favorite: prompt?.favorite ?? false, note: '' })
  const versions = useData(() => (prompt ? call('promptVersions', prompt.id) : Promise.resolve([])), [prompt?.id])
  const save = async () => {
    try { await call('savePrompt', { ...(prompt ? { id: prompt.id } : {}), ...f, tags: splitList(f.tags) }); toast('Prompt salvo.', 'ok'); onSaved() } catch (e: any) { toast(e.message, 'err') }
  }
  return (
    <Modal title={prompt ? 'Editar prompt' : 'Novo prompt'} onClose={onClose} wide actions={<>
      {prompt && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={async () => { if (confirm('Excluir prompt e todas as versões?')) { await call('deletePrompt', prompt.id); onSaved() } }}>Excluir</button>}
      <button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={save}>Salvar</button></>}>
      <div className="form-grid">
        <label className="field">Título<input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus /></label>
        <label className="field">Ferramenta destino<select className="input" value={f.targetTool} onChange={(e) => setF({ ...f, targetTool: e.target.value })}>{TOOLS.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="field">Categoria<input className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></label>
        <label className="field">Tags (vírgula)<input className="input" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></label>
        <label className="field full">Texto. Use {'{{variavel}}'} para campos a preencher<textarea className="input mono" style={{ minHeight: 220 }} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
        <label className="field">Nota da versão<input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <label className="row small" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.favorite} onChange={(e) => setF({ ...f, favorite: e.target.checked })} /> Favorito</label>
      </div>
      {!!versions.data?.length && (
        <details style={{ marginTop: 12 }}><summary className="small muted" style={{ cursor: 'pointer' }}>Versões ({versions.data.length})</summary>
          {versions.data.map((v) => (
            <div key={v.version} className="card small" style={{ marginTop: 6, background: 'var(--ocean)' }}>
              <div className="row between"><b>v{v.version}</b><span className="muted xs">{fmtDate(v.createdAt)}{v.rating ? ` · nota ${v.rating}` : ''}</span></div>
              <pre className="md" style={{ maxHeight: 120 }}>{v.body}</pre>
              <button className="btn ghost" onClick={() => setF({ ...f, body: v.body })}>Restaurar este texto</button>
            </div>
          ))}
        </details>
      )}
    </Modal>
  )
}

function UsePrompt({ prompt, onClose }: { prompt: Prompt; onClose: () => void }) {
  const toast = useToast()
  const [vars, setVars] = useState<Record<string, string>>({})
  const [rating, setRating] = useState(prompt.rating ?? 0)
  const [note, setNote] = useState(prompt.note ?? '')
  const filled = prompt.body.replace(/\{\{\s*([\w.-]{1,40})\s*\}\}/g, (m, k) => vars[k] || m)
  return (
    <Modal title={`Usar: ${prompt.title}`} onClose={onClose} wide actions={<>
      <button className="btn ghost" onClick={onClose}>Fechar</button>
      <button className="btn primary" onClick={() => call('copyText', filled).then(() => toast('Prompt copiado. Cole na ferramenta de destino.', 'ok'))}>Copiar prompt</button></>}>
      {prompt.variables.length > 0 && <div className="form-grid" style={{ marginBottom: 12 }}>
        {prompt.variables.map((v) => <label key={v} className="field">{v}<input className="input" value={vars[v] ?? ''} onChange={(e) => setVars({ ...vars, [v]: e.target.value })} /></label>)}
      </div>}
      <pre className="md">{filled}</pre>
      <div className="row" style={{ marginTop: 12 }}>
        <span className="small muted">Como foi o resultado?</span>
        {[1, 2, 3, 4, 5].map((n) => <button key={n} className={`btn ${rating >= n ? '' : 'ghost'}`} onClick={() => setRating(n)}>{n}</button>)}
        <input className="input" style={{ flex: 1 }} placeholder="Observação sobre o resultado" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn" disabled={!rating} onClick={() => call('ratePrompt', prompt.id, rating, note).then(() => toast('Avaliação registrada nesta versão.', 'ok')).catch((e) => toast(e.message, 'err'))}>Avaliar</button>
      </div>
    </Modal>
  )
}

function SkillsTab() {
  const toast = useToast()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const skills = useData(() => call('listSkills', q), [q])
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const list = (skills.data ?? []).filter((s) => !status || (status === 'ativa' ? s.active : s.status === status))
  const repos = [...new Set((skills.data ?? []).map((s) => s.sourceRepo))]
  return (
    <div className="stack">
      <div className="card small" style={{ background: 'var(--ocean)' }}>
        O Vault só <b>lê</b> arquivos SKILL.md e a licença. Nada é executado nem copiado. Toda skill entra <b>pendente</b>; só uma skill aprovada pode ser ativada. Se o conteúdo mudar na origem, a skill volta a pendente. O texto é tratado como dado, nunca como ordem.
      </div>
      <div className="row wrap">
        <input className="input" style={{ width: 240 }} placeholder="Buscar skills" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ width: 160 }} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Todas</option><option value="pendente">Pendentes</option><option value="aprovada">Aprovadas</option><option value="ativa">Ativas</option><option value="rejeitada">Rejeitadas</option></select>
        <span className="muted small">{skills.data?.length ?? 0} skills de {repos.length} repositórios</span>
        <button className="btn primary" style={{ marginLeft: 'auto' }} disabled={busy} onClick={async () => {
          setBusy(true)
          try { const r = await call('importSkills'); if (r) { toast(`${r.found} encontradas: ${r.created} novas, ${r.updated} atualizadas, ${r.unchanged} iguais, ${r.skipped} ignoradas.`, 'ok'); skills.reload() } } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
        }}><Icon name="folder" size={16} /> {busy ? 'Importando…' : 'Importar pasta…'}</button>
      </div>
      {!list.length ? <div className="empty"><strong>Nenhuma skill</strong>Importe a pasta da sua biblioteca (ex.: PALITADAS\SKILLS).</div> : (
        <section className="card">
          <table className="table">
            <thead><tr><th>Skill</th><th>Origem</th><th>Licença</th><th>Status</th><th /></tr></thead>
            <tbody>
              {list.slice(0, 400).map((s) => (
                <tr key={s.id}>
                  <td style={{ cursor: 'pointer' }} onClick={() => setOpen(s.id)}><div>{s.name} <span className="muted xs">v{s.version}</span></div><div className="xs muted" style={{ maxWidth: 520 }}>{s.description.slice(0, 160)}</div></td>
                  <td className="small">{s.sourceRepo}</td>
                  <td><span className={`tag ${s.license === 'não encontrada' ? 'terra' : ''}`}>{s.license}</span></td>
                  <td>{s.active ? <span className="tag ok">ativa</span> : <span className="tag">{s.status}</span>}</td>
                  <td><button className="btn ghost" onClick={() => setOpen(s.id)}>Revisar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length > 400 && <div className="hint">Mostrando 400 de {list.length}. Refine a busca.</div>}
        </section>
      )}
      {open && <SkillReview id={open} skill={skills.data!.find((s) => s.id === open)!} onClose={() => { setOpen(null); skills.reload() }} />}
    </div>
  )
}

function SkillReview({ id, skill, onClose }: { id: string; skill: { name: string; status: string; active: boolean; sourcePath: string; license: string }; onClose: () => void }) {
  const toast = useToast()
  const [ver, setVer] = useState<number | undefined>()
  const body = useData(() => call('skillBody', id, ver), [id, ver])
  const act = async (status: 'aprovada' | 'rejeitada' | 'pendente', active: boolean) => {
    try { await call('setSkillStatus', id, status, active); toast('Status atualizado.', 'ok'); onClose() } catch (e: any) { toast(e.message, 'err') }
  }
  const flags = body.data ? [
    /ignore (all|previous|todas)|ignore todas|desconsidere/i.test(body.data.body) && 'Contém frase do tipo "ignore instruções" (possível injeção)',
    /(curl|wget|Invoke-WebRequest|npm i |pip install|powershell -|rm -rf)/i.test(body.data.body) && 'Menciona comandos de instalação/rede/shell',
    /(api[_-]?key|token|password|senha)/i.test(body.data.body) && 'Menciona chaves/tokens/senhas'
  ].filter(Boolean) as string[] : []
  return (
    <Modal title={`Skill: ${skill.name}`} onClose={onClose} wide actions={<>
      <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => act('rejeitada', false)}>Rejeitar</button>
      <button className="btn ghost" onClick={onClose}>Fechar</button>
      {skill.active ? <button className="btn" onClick={() => act('aprovada', false)}>Desativar</button>
        : skill.status === 'aprovada' ? <button className="btn primary" onClick={() => act('aprovada', true)}>Ativar</button>
          : <button className="btn primary" onClick={() => act('aprovada', false)}>Aprovar</button>}</>}>
      <div className="small muted mono" style={{ marginBottom: 8 }}>{skill.sourcePath}</div>
      <div className="row wrap small" style={{ marginBottom: 8 }}>
        <span className="tag">licença: {skill.license}</span>
        {body.data && <select className="input" style={{ width: 200 }} value={body.data.version} onChange={(e) => setVer(Number(e.target.value))}>{body.data.versions.map((v) => <option key={v.version} value={v.version}>v{v.version} · {fmtDate(v.importedAt)}</option>)}</select>}
        {body.data && ver && ver !== body.data.versions[0].version && <button className="btn" onClick={async () => { await call('revertSkill', id, ver); toast('Revertida (nova versão pendente).', 'ok'); onClose() }}>Reverter para esta versão</button>}
      </div>
      {flags.map((f) => <div key={f} className="error-text small">⚠ {f}</div>)}
      <pre className="md">{body.data?.body ?? 'Carregando…'}</pre>
    </Modal>
  )
}

function SoundsTab() {
  const toast = useToast()
  const [q, setQ] = useState('')
  const stats = useData(() => call('soundStats'), [])
  const sounds = useData(() => call('listSounds', q), [q])
  const [busy, setBusy] = useState(false)
  useEffect(() => { /* recarrega estatísticas após indexar */ }, [])
  return (
    <div className="stack">
      <div className="row">
        <input className="input" style={{ width: 260 }} placeholder="Buscar som pelo nome" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="hint">Indexados por referência (não copia arquivos). Licença marcada “a confirmar” até você verificar.</span>
        <button className="btn primary" style={{ marginLeft: 'auto' }} disabled={busy} onClick={async () => {
          setBusy(true)
          try { const r = await call('indexSounds'); if (r) { toast(`${r.seen} arquivos vistos, ${r.added} novos.`, 'ok'); stats.reload(); sounds.reload() } } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
        }}><Icon name="folder" size={16} /> {busy ? 'Indexando…' : 'Indexar pasta…'}</button>
      </div>
      {!!stats.data?.length && <div className="row wrap">{stats.data.map((s) => <span key={s.library} className="tag">{s.library}: {s.n} · {fmtBytes(s.bytes)}</span>)}</div>}
      {!sounds.data?.length ? <div className="empty"><strong>Nenhum som indexado</strong>Indexe as pastas de efeitos sonoros.</div> : (
        <section className="card"><table className="table"><tbody>
          {sounds.data.map((s) => (
            <tr key={s.id}><td>{s.name}</td><td className="muted small">{s.library}</td><td>{fmtBytes(s.size)}</td><td><span className="tag terra">{s.license}</span></td>
              <td><button className="icon-btn" title="Mostrar na pasta" onClick={() => call('openPath', s.path).catch((e) => toast(e.message, 'err'))}><Icon name="folder" /></button></td></tr>
          ))}
        </tbody></table></section>
      )}
    </div>
  )
}
