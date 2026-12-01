import { useEffect, useState } from 'react'
import { fmtTime } from '../../../shared/production'
import { call, useData, useToast, Icon, fmtDate, fmtBytes } from '../lib'
import { ProjectPicker } from '../components/ProjectPicker'

type Job = Awaited<ReturnType<typeof listJobs>>[number]
const listJobs = () => call('listJobs')
const STATUS: Record<string, string> = { queued: 'na fila', running: 'rodando', succeeded: 'concluído', failed: 'falhou', cancelled: 'cancelado' }

/** Atualiza a lista de jobs a cada 1 s enquanto houver algo rodando. */
export function useJobs() {
  const [jobs, setJobs] = useState<Job[]>([])
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      try { const j = await listJobs(); if (!alive) return; setJobs(j); timer = setTimeout(tick, j.some((x) => x.status === 'queued' || x.status === 'running') ? 1000 : 4000) }
      catch { timer = setTimeout(tick, 5000) }
    }
    void tick()
    return () => { alive = false; clearTimeout(timer) }
  }, [])
  return jobs
}
/** Espera um job terminar (para encadear ações na UI). */
export async function waitJob(id: string) {
  for (;;) {
    const j = (await listJobs()).find((x) => x.id === id)
    if (j && !['queued', 'running'].includes(j.status)) return j
    await new Promise((r) => setTimeout(r, 700))
  }
}

export function MediaPage() {
  const [tab, setTab] = useState<'legendas' | 'cortes' | 'cortador' | 'fila' | 'diagnostico'>('legendas')
  const tabs = [['legendas', 'Legendas (SRT)'], ['cortes', 'Cortes e QA'], ['cortador', 'Cortador Automático'], ['fila', 'Fila de tarefas'], ['diagnostico', 'Diagnóstico']] as const
  return (
    <>
      <div className="page-head"><div><h1>Mídia e legendas</h1><p>Tudo offline: FFmpeg e Whisper locais. Os originais nunca são alterados; as saídas vão para a pasta de trabalho.</p></div></div>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'legendas' && <SubtitlesTab />}
      {tab === 'cortes' && <CutsTab />}
      {tab === 'cortador' && <CortadorTab />}
      {tab === 'fila' && <JobsList />}
      {tab === 'diagnostico' && <Diagnostics />}
    </>
  )
}

export function JobsList({ kinds }: { kinds?: string[] }) {
  const toast = useToast()
  const jobs = useJobs().filter((j) => !kinds || kinds.includes(j.kind))
  if (!jobs.length) return <div className="empty small"><strong>Nenhuma tarefa</strong>Transcrições, cortes e análises aparecem aqui.</div>
  return (
    <section className="card"><table className="table"><tbody>
      {jobs.slice(0, 30).map((j) => (
        <tr key={j.id}>
          <td style={{ width: '45%' }}>{j.label}<div className="xs muted">{fmtDate(j.createdAt)}</div></td>
          <td style={{ width: 160 }}>
            {j.status === 'running' ? (j.progress != null ? <div className="progress" title={`${Math.round(j.progress * 100)}%`}><div style={{ width: `${j.progress * 100}%` }} /></div> : <span className="muted">processando…</span>)
              : <span className={`tag ${j.status === 'succeeded' ? 'ok' : j.status === 'failed' ? 'err' : ''}`}>{STATUS[j.status]}</span>}
          </td>
          <td className="small">{j.error && <span className="error-text">{j.error}</span>}{j.output?.output && <span className="mono muted">{j.output.output}</span>}</td>
          <td style={{ width: 90, textAlign: 'right' }}>
            {['queued', 'running'].includes(j.status) && <button className="btn ghost" onClick={() => call('cancelJob', j.id).catch((e) => toast(e.message, 'err'))}>Cancelar</button>}
            {j.status === 'succeeded' && j.output?.output && <button className="icon-btn" title="Mostrar na pasta" onClick={() => call('openPath', j.output.output).catch((e) => toast(e.message, 'err'))}><Icon name="folder" /></button>}
          </td>
        </tr>
      ))}
    </tbody></table></section>
  )
}

function FilePick({ value, onChange, kind = 'video', label = 'Escolher vídeo…' }: { value: string; onChange: (p: string) => void; kind?: 'video' | 'image' | 'srt'; label?: string }) {
  return (
    <div className="row" style={{ flex: 1 }}>
      <input className="input mono" readOnly value={value} placeholder="Nenhum arquivo selecionado" />
      <button className="btn" onClick={async () => { const p = await call('pickMediaFile', kind); if (p) onChange(p) }}><Icon name="folder" size={16} /> {label}</button>
    </div>
  )
}

function SubtitlesTab() {
  const toast = useToast()
  const tools = useData(() => call('mediaTools'), [])
  const [file, setFile] = useState('')
  const [lang, setLang] = useState<'pt' | 'de' | 'en' | 'es' | 'auto'>('pt')
  const list = useData(() => call('listTranscripts'), [])
  const [open, setOpen] = useState<string | null>(null)
  const available = !!tools.data?.python && Object.keys(tools.data?.whisperModels ?? {}).length > 0
  return (
    <div className="stack">
      <section className="card stack">
        <h2>Gerar legenda (MP4 → SRT)</h2>
        {!available && tools.data && <div className="error-text small">Transcrição indisponível: {tools.data.problems.join(' ')}</div>}
        <div className="row wrap">
          <FilePick value={file} onChange={setFile} />
          <select className="input" style={{ width: 150 }} value={lang} onChange={(e) => setLang(e.target.value as any)} aria-label="Idioma">
            <option value="pt">Português</option><option value="de">Alemão</option><option value="en">Inglês</option><option value="es">Espanhol</option><option value="auto">Detectar</option>
          </select>
          <button className="btn primary" disabled={!file || !available} onClick={async () => {
            try {
              const id = await call('transcribe', file, lang, null)
              toast('Transcrição na fila. Acompanhe abaixo.', 'info')
              const j = await waitJob(id)
              if (j.status === 'succeeded') { list.reload(); setOpen(j.output.transcriptId); toast(`Pronto: ${j.output.segments} legendas.`, 'ok') } else if (j.status === 'failed') toast(j.error ?? 'Falhou.', 'err')
            } catch (e: any) { toast(e.message, 'err') }
          }}>Transcrever</button>
        </div>
        <div className="hint">Modelo e threads em Configurações. No i7-2600, o modelo "small" leva aproximadamente o tempo real do vídeo (medido: ~9 s de fala em poucos segundos com "base").</div>
        <JobsList kinds={['transcribe']} />
      </section>
      <section className="card stack">
        <div className="row between"><h2>Transcrições</h2>
          <button className="btn ghost" onClick={async () => { const id = await call('importSrt', lang === 'auto' ? 'pt' : lang).catch((e) => toast(e.message, 'err')); if (id) { list.reload(); setOpen(id) } }}>Importar SRT…</button></div>
        {!list.data?.length ? <div className="hint">Nenhuma ainda.</div> : (
          <table className="table"><tbody>{list.data.map((t) => (
            <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(t.id)} className={open === t.id ? 'sel' : ''}>
              <td className="mono">{t.sourcePath.split(/[\\/]/).pop()}</td><td>{t.language}</td><td className="muted">{t.model}</td><td>{t.segments} legendas{t.edited ? ' · editada' : ''}</td><td className="muted xs">{fmtDate(t.createdAt)}</td>
            </tr>
          ))}</tbody></table>
        )}
      </section>
      {open && <SrtEditor id={open} onSaved={list.reload} />}
    </div>
  )
}

function SrtEditor({ id, onSaved }: { id: string; onSaved: () => void }) {
  const toast = useToast()
  const tr = useData(() => call('getTranscript', id), [id])
  const [segs, setSegs] = useState<{ start: number; end: number; text: string }[]>([])
  useEffect(() => { if (tr.data) setSegs(tr.data.segments) }, [tr.data])
  const parse = (s: string) => { const m = /^(\d+):(\d+):(\d+)[,.](\d+)$/.exec(s.trim()); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0').slice(0, 3) / 1000 : NaN }
  const set = (i: number, k: 'start' | 'end' | 'text', v: string) => setSegs(segs.map((s, j) => (j !== i ? s : k === 'text' ? { ...s, text: v } : Number.isNaN(parse(v)) ? s : { ...s, [k]: parse(v) })))
  if (!tr.data) return null
  return (
    <section className="card stack">
      <div className="row wrap">
        <h2>Editor de legenda</h2><span className="muted small mono">{tr.data.sourcePath.split(/[\\/]/).pop()}</span>
        <span style={{ marginLeft: 'auto' }} className="row">
          <button className="btn primary" onClick={async () => { try { await call('saveTranscript', id, segs); onSaved(); toast('Legenda salva.', 'ok') } catch (e: any) { toast(e.message, 'err') } }}>Salvar edições</button>
          {(['srt', 'vtt', 'txt'] as const).map((f) => <button key={f} className="btn" onClick={async () => { try { const p = await call('exportTranscript', id, f); toast(`Exportado: ${p}`, 'ok'); void call('openPath', p) } catch (e: any) { toast(e.message, 'err') } }}>{f.toUpperCase()}</button>)}
          <button className="btn" title="Gera uma CÓPIA do vídeo com a legenda queimada" onClick={async () => { try { await call('burnSubtitles', id); toast('Cópia legendada na fila (aba Fila de tarefas).', 'info') } catch (e: any) { toast(e.message, 'err') } }}>Queimar no vídeo (cópia)</button>
        </span>
      </div>
      <div className="hint">Formato do tempo: 00:00:01,250. Salve antes de exportar. As exportações são UTF-8.</div>
      <div style={{ maxHeight: '55vh', overflowY: 'auto' }}>
        {segs.map((s, i) => (
          <div key={i} className="seg-row">
            <input defaultValue={fmtTime(s.start)} onBlur={(e) => set(i, 'start', e.target.value)} aria-label={`Início ${i + 1}`} key={`a${i}-${s.start}`} />
            <input defaultValue={fmtTime(s.end)} onBlur={(e) => set(i, 'end', e.target.value)} aria-label={`Fim ${i + 1}`} key={`b${i}-${s.end}`} />
            <textarea value={s.text} onChange={(e) => set(i, 'text', e.target.value)} aria-label={`Texto ${i + 1}`} />
            <button className="icon-btn" aria-label="Remover" onClick={() => setSegs(segs.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>
          </div>
        ))}
      </div>
    </section>
  )
}

function CutsTab() {
  const toast = useToast()
  const [file, setFile] = useState('')
  const [info, setInfo] = useState<any>(null)
  const [start, setStart] = useState('0')
  const [end, setEnd] = useState('30')
  const [vertical, setVertical] = useState(true)
  const [tid, setTid] = useState('')
  const [preset, setPreset] = useState('youtube-shorts')
  const [qa, setQa] = useState<any>(null)
  const transcripts = useData(() => call('listTranscripts'), [])
  useEffect(() => { setInfo(null); setQa(null); if (file) call('probe', file).then(setInfo).catch((e) => toast(e.message, 'err')) }, [file]) // eslint-disable-line react-hooks/exhaustive-deps
  const matching = (transcripts.data ?? []).filter((t) => t.sourcePath === file)
  return (
    <div className="stack">
      <section className="card stack">
        <h2>Vídeo de origem</h2>
        <FilePick value={file} onChange={setFile} />
        {info && <div className="row wrap small"><span className="tag">{info.width}×{info.height}</span><span className="tag">{info.duration?.toFixed(1)} s</span><span className="tag">{info.fps} fps</span><span className="tag">{info.vcodec}/{info.acodec ?? 'sem áudio'}</span><span className="tag">{fmtBytes(info.size)}</span></div>}
      </section>
      <div className="grid cols-2">
        <section className="card stack">
          <h2>Corte</h2>
          <div className="mini-grid">
            <label className="field">Início (s)<input type="number" min={0} step={0.1} className="input" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label className="field">Fim (s)<input type="number" min={0} step={0.1} className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
            <label className="field">Duração<input className="input" readOnly value={`${Math.max(0, Number(end) - Number(start)).toFixed(1)} s`} /></label>
          </div>
          <label className="row small"><input type="checkbox" checked={vertical} onChange={(e) => setVertical(e.target.checked)} /> Vertical 9:16 (1080×1920, corte central)</label>
          <label className="field">Legenda queimada (opcional)
            <select className="input" value={tid} onChange={(e) => setTid(e.target.value)}><option value="">Sem legenda</option>{matching.map((t) => <option key={t.id} value={t.id}>{t.language} · {t.model} · {fmtDate(t.createdAt)}</option>)}</select>
            {file && !matching.length && <span className="hint">Transcreva este vídeo na aba Legendas para poder queimar a legenda.</span>}
          </label>
          <button className="btn primary" disabled={!file} onClick={async () => {
            try { await call('cut', { src: file, start: Number(start), end: Number(end), vertical, transcriptId: tid || null, label: vertical ? 'vertical' : 'corte' }); toast('Corte na fila.', 'info') } catch (e: any) { toast(e.message, 'err') }
          }}>Gerar corte</button>
        </section>
        <section className="card stack">
          <h2>QA técnico</h2>
          <select className="input" value={preset} onChange={(e) => setPreset(e.target.value)}>
            <option value="youtube-longo">YouTube (longo)</option><option value="youtube-shorts">YouTube Shorts</option><option value="tiktok">TikTok</option><option value="instagram-reels">Instagram Reels</option><option value="kwai">Kwai</option>
          </select>
          <button className="btn" disabled={!file} onClick={async () => {
            try { const id = await call('qaCheck', file, preset as any); const j = await waitJob(id); j.status === 'succeeded' ? setQa(j.output) : toast(j.error ?? 'Falhou', 'err') } catch (e: any) { toast(e.message, 'err') }
          }}>Verificar</button>
          {qa && <table className="table"><tbody>{qa.items.map((i: any) => (
            <tr key={i.check}><td>{i.status === 'ok' ? '✓' : i.status === 'aviso' ? '•' : '✕'} {i.check}</td><td className="small muted">{i.detail}</td></tr>
          ))}</tbody></table>}
          {qa && <div className="hint">{qa.note} Limites configurados não foram verificados em fonte oficial nesta versão.</div>}
        </section>
      </div>
      <JobsList kinds={['cut', 'qa']} />
    </div>
  )
}

function CortadorTab() {
  const toast = useToast()
  const tools = useData(() => call('mediaTools'), [])
  const sessions = useData(() => call('cortadorSessions'), [])
  const [pid, setPid] = useState('')
  const clips = useData(() => call('listClips'), [])
  return (
    <div className="stack">
      <section className="card stack small">
        <div className="row between"><h2>Cortador Automático</h2>
          <button className="btn" disabled={!tools.data?.cortadorExe} onClick={() => call('openCortador').catch((e) => toast(e.message, 'err'))}>Abrir o Cortador</button></div>
        <div>Integração por <b>pasta de saída</b>: os clipes gerados pelo Cortador são importados <b>por referência</b> (caminho + SHA-256), com nota e SRT. O Cortador não é modificado.</div>
        <div className="muted">Programa: <span className="mono">{tools.data?.cortadorExe ?? 'não encontrado'}</span></div>
        <div className="muted">Saída: <span className="mono">{tools.data?.cortadorOutput ?? 'não encontrada (configure em Configurações)'}</span></div>
        <div className="error-text">Material de terceiros (lives, podcasts): confirme a autorização ou titularidade antes de publicar. Monetização de conteúdo reutilizado não é garantida.</div>
      </section>
      <section className="card stack">
        <div className="row"><h2>Sessões</h2><span style={{ marginLeft: 'auto' }} className="row small">Vincular ao projeto <ProjectPicker value={pid} onChange={setPid} /></span></div>
        {!sessions.data?.length ? <div className="hint">Nenhuma sessão encontrada.</div> : (
          <table className="table"><tbody>{sessions.data.map((s) => (
            <tr key={s.session}><td className="mono">{s.session}</td><td>{s.clips} clipes</td><td>{s.imported} importados</td><td className="muted xs">{fmtDate(s.modifiedAt)}</td>
              <td><button className="btn" disabled={s.imported >= s.clips} onClick={async () => {
                try { const j = await waitJob(await call('importCortadorSession', s.session, pid || null)); toast(j.status === 'succeeded' ? `${j.output.added} clipes importados.` : j.error ?? 'Falhou', j.status === 'succeeded' ? 'ok' : 'err'); sessions.reload(); clips.reload() } catch (e: any) { toast(e.message, 'err') }
              }}>Importar</button></td></tr>
          ))}</tbody></table>
        )}
      </section>
      {!!clips.data?.length && (
        <section className="card"><h2 style={{ marginBottom: 8 }}>Clipes importados</h2><table className="table"><tbody>
          {clips.data.map((c) => (
            <tr key={c.id}><td><span className="score">{c.score ?? '–'}</span></td><td>{c.title}<div className="xs muted">{c.session}{c.srtPath ? ' · com SRT' : ''}{c.missing ? ' · ARQUIVO AUSENTE' : ''}</div></td>
              <td>{fmtBytes(c.size)}</td><td><button className="icon-btn" title="Mostrar na pasta" onClick={() => call('openPath', c.path).catch((e) => toast(e.message, 'err'))}><Icon name="folder" /></button></td></tr>
          ))}
        </tbody></table><div className="hint">A nota é do Cortador; não é previsão de desempenho.</div></section>
      )}
    </div>
  )
}

function Diagnostics() {
  const t = useData(() => call('mediaTools', true), [])
  if (!t.data) return <div className="muted">Verificando…</div>
  const d = t.data
  const Row = ({ k, ok, v }: { k: string; ok: boolean; v: string }) => <tr><td>{ok ? '✓' : '✕'} {k}</td><td className="mono small">{v}</td></tr>
  return (
    <section className="card stack">
      <table className="table"><tbody>
        <Row k="FFmpeg" ok={!!d.ffmpeg} v={d.ffmpeg ? `${d.ffmpeg} (${d.ffmpegSource})` : 'não encontrado'} />
        <Row k="ffprobe" ok={!!d.ffprobe} v={d.ffprobe ?? '—'} />
        <Row k="Python (transcrição)" ok={!!d.python} v={d.python ? `${d.python}. ${d.whisperSource}` : 'indisponível'} />
        <Row k="Modelos Whisper locais" ok={Object.keys(d.whisperModels).length > 0} v={Object.keys(d.whisperModels).join(', ') || 'nenhum'} />
        <Row k="Cortador Automático" ok={!!d.cortadorExe} v={d.cortadorExe ?? 'não encontrado'} />
        <Row k="Blender" ok={d.blender.length > 0} v={d.blender.map((b) => b.version).join(', ') || 'não encontrado'} />
      </tbody></table>
      {d.problems.map((p) => <div key={p} className="error-text small">{p}</div>)}
      <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={t.reload}>Verificar de novo</button>
    </section>
  )
}
