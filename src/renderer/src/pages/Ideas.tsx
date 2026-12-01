import { useEffect, useState } from 'react'
import { IDEA_STATUS, CONTINUITY_KIND } from '../../../shared/production'
import { call, useData, useToast, Icon, Modal, fmtDate } from '../lib'
import { ProjectPicker } from '../components/ProjectPicker'
import type { Nav } from '../App'

type Idea = Awaited<ReturnType<typeof listIdeas>>[number]
const listIdeas = (p: string) => call('listIdeas', p)
const STATUS_LABEL: Record<string, string> = { nova: 'Nova', avaliando: 'Avaliando', aprovada: 'Aprovada', convertida: 'Convertida', descartada: 'Descartada' }
const KIND_LABEL: Record<string, string> = { fato: 'Fato', decisao: 'Decisão', tema: 'Tema recorrente', regra: 'Regra' }

export function IdeasPage({ nav }: { nav: Nav }) {
  const [pid, setPid] = useState('')
  const [tab, setTab] = useState<'ideias' | 'personagens' | 'continuidade'>('ideias')
  return (
    <>
      <div className="page-head">
        <div><h1>Ideias e bíblia</h1><p>Banco de ideias priorizado, personagens e continuidade narrativa por canal.</p></div>
        <ProjectPicker value={pid} onChange={setPid} />
      </div>
      <div className="tabs">
        {(['ideias', 'personagens', 'continuidade'] as const).map((t) => <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
      </div>
      {pid && tab === 'ideias' && <IdeasTab pid={pid} nav={nav} />}
      {pid && tab === 'personagens' && <CharactersTab pid={pid} />}
      {pid && tab === 'continuidade' && <ContinuityTab pid={pid} />}
    </>
  )
}

function IdeasTab({ pid, nav }: { pid: string; nav: Nav }) {
  const toast = useToast()
  const ideas = useData(() => listIdeas(pid), [pid])
  const [edit, setEdit] = useState<Idea | 'new' | null>(null)
  const [filter, setFilter] = useState('ativas')
  const list = (ideas.data ?? []).filter((i) => filter === 'todas' || (filter === 'ativas' ? !['convertida', 'descartada'].includes(i.status) : i.status === filter))
  return (
    <div className="stack">
      <div className="row">
        <select className="input" style={{ width: 180 }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtro de status">
          <option value="ativas">Ativas</option><option value="todas">Todas</option>
          {IDEA_STATUS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <span className="hint">Prioridade = impacto × confiança ÷ esforço (1–5 cada). É uma ordenação, não uma previsão.</span>
        <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => setEdit('new')}><Icon name="plus" size={16} /> Nova ideia</button>
      </div>
      {!list.length ? <div className="empty"><strong>Nenhuma ideia aqui</strong>Registre ideias com hipótese para comparar com o resultado depois.</div> : (
        <section className="card">
          <table className="table">
            <thead><tr><th>Prior.</th><th>Ideia</th><th>I/E/C</th><th>Status</th><th /></tr></thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id}>
                  <td><span className="score">{i.priority}</span></td>
                  <td style={{ cursor: 'pointer' }} onClick={() => setEdit(i)}><div>{i.title}</div>{i.hypothesis && <div className="xs muted">Hipótese: {i.hypothesis}</div>}</td>
                  <td className="muted">{i.impact}/{i.effort}/{i.confidence}</td>
                  <td><span className="tag">{STATUS_LABEL[i.status]}</span></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {i.episodeId
                      ? <button className="btn ghost" onClick={() => nav({ page: 'episodes', episodeId: i.episodeId!, projectId: pid })}>Ver episódio</button>
                      : <button className="btn" onClick={async () => { try { const e = await call('convertIdea', i.id); toast('Episódio criado a partir da ideia.', 'ok'); ideas.reload(); nav({ page: 'episodes', episodeId: e.id, projectId: pid }) } catch (er: any) { toast(er.message, 'err') } }}>Virar episódio</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {edit && <IdeaForm pid={pid} idea={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); ideas.reload() }} />}
    </div>
  )
}

function IdeaForm({ pid, idea, onClose, onSaved }: { pid: string; idea: Idea | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ title: idea?.title ?? '', description: idea?.description ?? '', impact: idea?.impact ?? 3, effort: idea?.effort ?? 3, confidence: idea?.confidence ?? 3, hypothesis: idea?.hypothesis ?? '', result: idea?.result ?? '', status: idea?.status ?? 'nova' })
  const [similar, setSimilar] = useState<{ idea: Idea; score: number }[]>([])
  const [rep, setRep] = useState<{ kind: string; title: string; score: number }[]>([])
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (f.title.trim().length < 4) { setSimilar([]); setRep([]); return }
    const t = setTimeout(() => {
      call('similarIdeas', pid, f.title, idea?.id).then(setSimilar).catch(() => {})
      call('repetitionCheck', pid, f.title).then((r) => setRep(r.filter((x) => x.kind === 'episódio'))).catch(() => {})
    }, 250)
    return () => clearTimeout(t)
  }, [f.title, pid, idea?.id])
  const save = async (dup = false) => {
    try {
      if (idea) await call('updateIdea', { id: idea.id, ...f })
      else await call('createIdea', { projectId: pid, ...f }, dup)
      toast('Ideia salva.', 'ok'); onSaved()
    } catch (e: any) { setErr(e.message) }
  }
  const n = (k: string) => (e: any) => setF({ ...f, [k]: Number(e.target.value) })
  return (
    <Modal title={idea ? 'Editar ideia' : 'Nova ideia'} onClose={onClose} actions={<>
      {idea && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={async () => { if (confirm('Excluir esta ideia?')) { await call('deleteIdea', idea.id); onSaved() } }}>Excluir</button>}
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      {!idea && err?.startsWith('Já existe') && <button className="btn" onClick={() => save(true)}>Salvar mesmo assim</button>}
      <button className="btn primary" onClick={() => save()} disabled={!f.title.trim()}>Salvar</button></>}>
      <div className="form-grid">
        <label className="field full">Título<input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus /></label>
        {(similar.length > 0 || rep.length > 0) && (
          <div className="full card small" style={{ background: 'var(--ocean)' }}>
            <b>Parecidas já registradas:</b>
            {similar.map((s) => <div key={s.idea.id}>· ideia: {s.idea.title} <span className="muted">({Math.round(s.score * 100)}%)</span></div>)}
            {rep.map((s, i) => <div key={i}>· episódio: {s.title} <span className="muted">({Math.round(s.score * 100)}%)</span></div>)}
          </div>
        )}
        <label className="field full">Descrição<textarea className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        <div className="full mini-grid">
          <label className="field">Impacto (1–5)<input type="number" min={1} max={5} className="input" value={f.impact} onChange={n('impact')} /></label>
          <label className="field">Esforço (1–5)<input type="number" min={1} max={5} className="input" value={f.effort} onChange={n('effort')} /></label>
          <label className="field">Confiança (1–5)<input type="number" min={1} max={5} className="input" value={f.confidence} onChange={n('confidence')} /></label>
        </div>
        <label className="field full">Hipótese (o que você espera e por quê)<input className="input" value={f.hypothesis} onChange={(e) => setF({ ...f, hypothesis: e.target.value })} /></label>
        <label className="field">Status
          <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as any })}>{IDEA_STATUS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
        </label>
        <label className="field">Resultado observado<input className="input" value={f.result} onChange={(e) => setF({ ...f, result: e.target.value })} placeholder="Preencha após publicar" /></label>
      </div>
      {err && <div className="error-text" style={{ marginTop: 10 }}>{err}</div>}
    </Modal>
  )
}

function CharactersTab({ pid }: { pid: string }) {
  const toast = useToast()
  const chars = useData(() => call('listCharacters', pid), [pid])
  const empty = { id: '', name: '', role: '', description: '', visual: '', voice: '', notes: '' }
  const [f, setF] = useState<typeof empty | null>(null)
  const save = async () => {
    try { const { id, ...rest } = f!; await call('saveCharacter', id ? { id, ...rest } : { projectId: pid, ...rest }); setF(null); chars.reload(); toast('Personagem salvo.', 'ok') } catch (e: any) { toast(e.message, 'err') }
  }
  const set = (k: string) => (e: any) => setF({ ...f!, [k]: e.target.value })
  return (
    <div className="stack">
      <div className="row"><span className="hint">Descrições visuais aqui viram referência para prompts e continuidade.</span>
        <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => setF(empty)}><Icon name="plus" size={16} /> Novo personagem</button></div>
      {!chars.data?.length ? <div className="empty"><strong>Nenhum personagem</strong>Cadastre os personagens fixos do canal.</div> : (
        <div className="grid cols-2">
          {chars.data.map((c) => (
            <section key={c.id} className="card stack small" style={{ cursor: 'pointer' }} onClick={() => setF({ ...empty, ...c })}>
              <div className="row between"><h2>{c.name}</h2><span className="muted xs">{c.role}</span></div>
              {c.visual && <div><span className="muted xs">VISUAL </span>{c.visual}</div>}
              {c.description && <div className="muted">{c.description}</div>}
            </section>
          ))}
        </div>
      )}
      {f && (
        <Modal title={f.id ? `Editar ${f.name}` : 'Novo personagem'} onClose={() => setF(null)} actions={<>
          {f.id && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={async () => { if (confirm('Excluir personagem?')) { await call('deleteCharacter', f.id); setF(null); chars.reload() } }}>Excluir</button>}
          <button className="btn ghost" onClick={() => setF(null)}>Cancelar</button><button className="btn primary" onClick={save} disabled={!f.name.trim()}>Salvar</button></>}>
          <div className="form-grid">
            <label className="field">Nome<input className="input" value={f.name} onChange={set('name')} autoFocus /></label>
            <label className="field">Papel<input className="input" value={f.role} onChange={set('role')} placeholder="protagonista, narrador…" /></label>
            <label className="field full">Descrição/personalidade<textarea className="input" value={f.description} onChange={set('description')} /></label>
            <label className="field full">Aparência (para prompts e continuidade)<textarea className="input" value={f.visual} onChange={set('visual')} /></label>
            <label className="field">Voz<input className="input" value={f.voice} onChange={set('voice')} /></label>
            <label className="field">Notas<input className="input" value={f.notes} onChange={set('notes')} /></label>
          </div>
        </Modal>
      )}
    </div>
  )
}

function ContinuityTab({ pid }: { pid: string }) {
  const toast = useToast()
  const notes = useData(() => call('listContinuity', pid), [pid])
  const eps = useData(() => call('listEpisodes', pid), [pid])
  const [kind, setKind] = useState<(typeof CONTINUITY_KIND)[number]>('fato')
  const [text, setText] = useState('')
  const [ep, setEp] = useState('')
  return (
    <div className="stack">
      <section className="card row wrap">
        <select className="input" style={{ width: 160 }} value={kind} onChange={(e) => setKind(e.target.value as any)}>{CONTINUITY_KIND.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
        <select className="input" style={{ width: 220 }} value={ep} onChange={(e) => setEp(e.target.value)}><option value="">Sem episódio</option>{eps.data?.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select>
        <input className="input" style={{ flex: 1, minWidth: 240 }} placeholder="Ex.: Golias usa armadura de bronze desde o ep. 3" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn primary" disabled={!text.trim()} onClick={async () => { try { await call('addContinuity', { projectId: pid, kind, text, episodeId: ep || null }); setText(''); notes.reload() } catch (e: any) { toast(e.message, 'err') } }}>Registrar</button>
      </section>
      {!notes.data?.length ? <div className="empty"><strong>Nada registrado</strong>Registre fatos, decisões e regras para manter a história coerente entre episódios.</div> : (
        <section className="card"><table className="table"><tbody>
          {notes.data.map((n) => (
            <tr key={n.id}><td style={{ width: 130 }}><span className="tag">{KIND_LABEL[n.kind]}</span></td><td>{n.text}{n.episodeTitle && <div className="xs muted">{n.episodeTitle}</div>}</td>
              <td className="muted xs" style={{ width: 120 }}>{fmtDate(n.createdAt)}</td>
              <td style={{ width: 40 }}><button className="icon-btn" aria-label="Excluir" onClick={async () => { await call('deleteContinuity', n.id); notes.reload() }}><Icon name="x" size={14} /></button></td></tr>
          ))}
        </tbody></table></section>
      )}
    </div>
  )
}
