import { useEffect, useMemo, useState } from 'react'
import { PLATFORMS, PLATFORM_LABEL } from '../../../shared/contracts'
import { checkMetadata } from '../../../shared/production'
import { call, useData, useToast, splitList, fmtDate } from '../lib'

type P = (typeof PLATFORMS)[number]

/** Metadados por plataforma com variantes A/B, versões e validação de limites (configuráveis, não verificados offline). */
export function MetadataEditor({ episodeId, platforms }: { episodeId: string; platforms: P[] }) {
  const toast = useToast()
  const all = useData(() => call('listMetadata', episodeId), [episodeId])
  const [platform, setPlatform] = useState<P>(platforms[0] ?? 'youtube')
  const [variant, setVariant] = useState<'A' | 'B' | 'C'>('A')
  const latest = all.data?.find((m) => m.platform === platform && m.variant === variant)
  const [f, setF] = useState({ title: '', description: '', tags: '', hashtags: '', rationale: '' })
  useEffect(() => {
    setF(latest ? { title: latest.title, description: latest.description, tags: latest.tags.join(', '), hashtags: latest.hashtags.join(' '), rationale: latest.rationale } : { title: '', description: '', tags: '', hashtags: '', rationale: '' })
  }, [latest?.id, platform, variant]) // eslint-disable-line react-hooks/exhaustive-deps
  const payload = { platform, title: f.title, description: f.description, tags: splitList(f.tags), hashtags: f.hashtags.split(/[\s,]+/).filter(Boolean) }
  const checks = useMemo(() => checkMetadata(payload), [f, platform]) // eslint-disable-line react-hooks/exhaustive-deps
  const history = (all.data ?? []).filter((m) => m.platform === platform)
  const selected = history.find((m) => m.selected)

  const save = async () => {
    try { const r = await call('saveMetadata', { episodeId, variant, rationale: f.rationale, ...payload }); all.reload(); toast(`Metadados ${PLATFORM_LABEL[platform]} ${variant} v${r.version} salvos.`, 'ok') } catch (e: any) { toast(e.message, 'err') }
  }
  const copyAll = () => {
    const txt = [f.title, '', f.description, '', payload.hashtags.join(' '), '', f.tags].filter((x, i) => x || i % 2).join('\n').trim()
    void call('copyText', txt).then(() => toast('Copiado para a área de transferência.', 'ok'))
  }

  return (
    <div className="stack">
      <div className="row wrap">
        {(platforms.length ? platforms : PLATFORMS).map((p) => <button key={p} className={`btn ${platform === p ? '' : 'ghost'}`} onClick={() => setPlatform(p as P)}>{PLATFORM_LABEL[p as P]}</button>)}
        <span style={{ marginLeft: 'auto' }} className="row small">Variante
          {(['A', 'B', 'C'] as const).map((v) => <button key={v} className={`btn ${variant === v ? '' : 'ghost'}`} onClick={() => setVariant(v)}>{v}{selected?.variant === v ? ' ✓' : ''}</button>)}
        </span>
      </div>
      <div className="form-grid">
        {platform === 'youtube' && <label className="field full">Título <span className="xs">{[...f.title].length} caracteres</span><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>}
        <label className="field full">{platform === 'youtube' ? 'Descrição' : 'Legenda / descrição'} <span className="xs">{[...f.description].length} caracteres</span>
          <textarea className="input" style={{ minHeight: 140 }} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        {platform === 'youtube' && <label className="field full">Tags (vírgula). Não garantem alcance<input className="input" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></label>}
        <label className="field full">Hashtags (espaço)<input className="input" value={f.hashtags} onChange={(e) => setF({ ...f, hashtags: e.target.value })} placeholder="#biblia #historia" /></label>
        <label className="field full">Justificativa / hipótese desta variante<input className="input" value={f.rationale} onChange={(e) => setF({ ...f, rationale: e.target.value })} placeholder="Ex.: pergunta no título para testar curiosidade" /></label>
      </div>
      <div className="stack" style={{ gap: 4 }}>
        {checks.map((c, i) => <div key={i} className={c.level === 'erro' ? 'error-text' : 'hint'}>{c.level === 'erro' ? '✕' : '•'} {c.message}</div>)}
      </div>
      <div className="row">
        <button className="btn ghost" onClick={copyAll}>Copiar tudo</button>
        {latest && !latest.selected && <button className="btn" onClick={async () => { await call('selectMetadata', latest.id); all.reload(); toast(`Variante ${variant} escolhida para publicação.`, 'ok') }}>Usar esta variante na publicação</button>}
        <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={save}>Salvar versão</button>
      </div>
      {history.length > 0 && (
        <details><summary className="small muted" style={{ cursor: 'pointer' }}>Histórico ({history.length})</summary>
          <table className="table"><tbody>{history.map((m) => (
            <tr key={m.id}><td style={{ width: 70 }}>{m.variant} v{m.version}{m.selected ? ' ✓' : ''}</td><td>{m.title || m.description.slice(0, 80)}</td><td className="muted xs">{fmtDate(m.createdAt)}</td></tr>
          ))}</tbody></table>
        </details>
      )}
    </div>
  )
}
