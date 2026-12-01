import { useEffect, useMemo, useState } from 'react'
import { scriptStats } from '../../../shared/production'
import { call, useData, useToast, Icon, fmtDate } from '../lib'

type Scene = { seconds: number; visual: string; narration: string; prompt: string; tool: string }
const TOOLS = ['', 'Blender', 'Flow', 'Wan', 'Dreamina', 'Claude Code', 'outro']

/** Editor de roteiro: cada salvamento gera uma versão. Estimativas são determinísticas (não usa IA). */
export function ScriptEditor({ episodeId, language }: { episodeId: string; language: string }) {
  const toast = useToast()
  const versions = useData(() => call('listScripts', episodeId), [episodeId])
  const [v, setV] = useState<number | null>(null)
  const cur = versions.data?.find((s) => s.version === v) ?? versions.data?.[0]
  const [f, setF] = useState({ body: '', hooks: [''] as string[], scenes: [] as Scene[], targetSeconds: '' as string | number, wordsPerMinute: 150, status: 'rascunho', unverified: '', language })
  useEffect(() => {
    if (cur) setF({ body: cur.body, hooks: cur.hooks.length ? cur.hooks : [''], scenes: cur.scenes, targetSeconds: cur.targetSeconds ?? '', wordsPerMinute: cur.wordsPerMinute, status: cur.status, unverified: cur.unverified, language: cur.language })
  }, [cur?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useMemo(() => scriptStats(f.body, f.wordsPerMinute, f.scenes), [f.body, f.wordsPerMinute, f.scenes])
  const target = Number(f.targetSeconds) || null

  const save = async () => {
    try {
      const r = await call('saveScript', { episodeId, language: f.language, body: f.body, hooks: f.hooks.filter((h) => h.trim()), scenes: f.scenes,
        targetSeconds: target, wordsPerMinute: f.wordsPerMinute, status: f.status, unverified: f.unverified })
      versions.reload(); setV(r.version); toast(`Roteiro salvo (v${r.version}).`, 'ok')
    } catch (e: any) { toast(e.message, 'err') }
  }
  const setScene = (i: number, k: keyof Scene, val: any) => setF({ ...f, scenes: f.scenes.map((s, j) => (j === i ? { ...s, [k]: val } : s)) })

  return (
    <div className="stack">
      <div className="row wrap small">
        <span className="tag bronze">{stats.words} palavras</span>
        <span className="tag">~{stats.estimatedSeconds}s de narração a {f.wordsPerMinute} ppm</span>
        <span className="tag">cenas somam {stats.scenesSeconds}s</span>
        {target && <span className={`tag ${Math.abs(stats.estimatedSeconds - target) > target * 0.15 ? 'terra' : 'ok'}`}>alvo {target}s</span>}
        <span style={{ marginLeft: 'auto' }} className="row">
          {versions.data && versions.data.length > 0 && (
            <select className="input" style={{ width: 170 }} value={cur?.version} onChange={(e) => setV(Number(e.target.value))} aria-label="Versão">
              {versions.data.map((s) => <option key={s.version} value={s.version}>v{s.version} · {fmtDate(s.createdAt)}</option>)}
            </select>
          )}
          {cur && <button className="btn ghost" onClick={async () => { const p = await call('exportScriptMarkdown', cur.id).catch((e) => toast(e.message, 'err')); if (p) toast('Markdown exportado.', 'ok') }}>Exportar .md</button>}
          <button className="btn primary" onClick={save}>Salvar nova versão</button>
        </span>
      </div>
      <div className="form-grid">
        <label className="field">Idioma<input className="input" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} /></label>
        <div className="mini-grid">
          <label className="field">Alvo (s)<input type="number" className="input" value={f.targetSeconds} onChange={(e) => setF({ ...f, targetSeconds: e.target.value })} /></label>
          <label className="field">Palavras/min<input type="number" className="input" value={f.wordsPerMinute} onChange={(e) => setF({ ...f, wordsPerMinute: Number(e.target.value) || 150 })} /></label>
          <label className="field">Status<select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="rascunho">Rascunho</option><option value="revisado">Revisado</option><option value="aprovado">Aprovado</option></select></label>
        </div>
        <div className="field full"><span>Ganchos alternativos (teste qual abre melhor)</span>
          {f.hooks.map((h, i) => (
            <div key={i} className="row"><input className="input" value={h} onChange={(e) => setF({ ...f, hooks: f.hooks.map((x, j) => (j === i ? e.target.value : x)) })} placeholder={`Gancho ${i + 1}`} />
              <button className="icon-btn" aria-label="Remover gancho" onClick={() => setF({ ...f, hooks: f.hooks.filter((_, j) => j !== i) })}><Icon name="x" size={14} /></button></div>
          ))}
          {f.hooks.length < 10 && <button className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setF({ ...f, hooks: [...f.hooks, ''] })}>+ gancho</button>}
        </div>
        <label className="field full">Texto / narração<textarea className="input" style={{ minHeight: 200 }} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
        <label className="field full">Afirmações não verificadas (marque o que precisa de fonte)<textarea className="input" value={f.unverified} onChange={(e) => setF({ ...f, unverified: e.target.value })} placeholder="Ex.: altura de Golias (fontes divergem)" /></label>
      </div>
      <div>
        <div className="row between" style={{ marginBottom: 8 }}><h3>Cenas / storyboard</h3>
          <button className="btn" onClick={() => setF({ ...f, scenes: [...f.scenes, { seconds: 5, visual: '', narration: '', prompt: '', tool: '' }] })}><Icon name="plus" size={14} /> Cena</button></div>
        {!f.scenes.length && <div className="hint">Nenhuma cena. Divida o roteiro em cenas com duração, ação visual, narração e prompt da ferramenta.</div>}
        {f.scenes.map((s, i) => (
          <div key={i} className="card stack" style={{ marginBottom: 8, background: 'var(--ocean)' }}>
            <div className="row"><b>Cena {i + 1}</b>
              <input type="number" className="input" style={{ width: 80 }} value={s.seconds} onChange={(e) => setScene(i, 'seconds', Number(e.target.value) || 0)} aria-label="Segundos" /> s
              <select className="input" style={{ width: 140 }} value={s.tool} onChange={(e) => setScene(i, 'tool', e.target.value)} aria-label="Ferramenta">{TOOLS.map((t) => <option key={t} value={t}>{t || 'ferramenta…'}</option>)}</select>
              <span style={{ marginLeft: 'auto' }} />
              <button className="icon-btn" disabled={i === 0} aria-label="Subir" onClick={() => { const a = [...f.scenes]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setF({ ...f, scenes: a }) }}>↑</button>
              <button className="icon-btn" aria-label="Remover cena" onClick={() => setF({ ...f, scenes: f.scenes.filter((_, j) => j !== i) })}><Icon name="trash" size={14} /></button>
            </div>
            <div className="form-grid">
              <label className="field">Visual / ação<textarea className="input" value={s.visual} onChange={(e) => setScene(i, 'visual', e.target.value)} /></label>
              <label className="field">Narração<textarea className="input" value={s.narration} onChange={(e) => setScene(i, 'narration', e.target.value)} /></label>
              <label className="field full">Prompt para a ferramenta<textarea className="input" value={s.prompt} onChange={(e) => setScene(i, 'prompt', e.target.value)} /></label>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
