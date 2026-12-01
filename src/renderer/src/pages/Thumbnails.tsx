import { useCallback, useEffect, useRef, useState } from 'react'
import { call, useData, useToast, Icon } from '../lib'
import { waitJob } from './Media'

type Format = '16:9' | '9:16'
const SIZE: Record<Format, [number, number]> = { '16:9': [1280, 720], '9:16': [1080, 1920] }
const FONTS = ['Impact', 'Arial Black', 'Segoe UI Black', 'Georgia', 'Segoe UI']
interface Layer { id: string; text: string; x: number; y: number; size: number; color: string; stroke: string; strokeW: number; shadow: boolean; font: string; upper: boolean; align: CanvasTextAlign; box: string | null }
interface Design { format: Format; bgPath: string | null; zoom: number; ox: number; oy: number; darken: number; vignette: boolean; layers: Layer[]; brand: string }
const newLayer = (i = 0): Layer => ({ id: Math.random().toString(36).slice(2), text: i ? 'SUBTÍTULO' : 'TEXTO FORTE', x: 0.06, y: i ? 0.82 : 0.7, size: i ? 0.05 : 0.11, color: '#F3EDE1', stroke: '#101E29', strokeW: 0.12, shadow: true, font: 'Impact', upper: true, align: 'left', box: null })
const blank = (format: Format = '16:9'): Design => ({ format, bgPath: null, zoom: 1, ox: 0, oy: 0, darken: 0.15, vignette: true, layers: [newLayer()], brand: '' })

// Contraste WCAG entre cor do texto e luminância média do fundo
const lum = (r: number, g: number, b: number) => { const f = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

function render(canvas: HTMLCanvasElement, d: Design, img: HTMLImageElement | null) {
  const [W, H] = SIZE[d.format]
  canvas.width = W; canvas.height = H
  const c = canvas.getContext('2d')!
  c.fillStyle = '#101E29'; c.fillRect(0, 0, W, H)
  if (img) {
    const s = Math.max(W / img.width, H / img.height) * d.zoom
    const w = img.width * s, h = img.height * s
    c.drawImage(img, (W - w) / 2 + d.ox * W, (H - h) / 2 + d.oy * H, w, h)
  }
  if (d.darken > 0) { c.fillStyle = `rgba(0,0,0,${d.darken})`; c.fillRect(0, 0, W, H) }
  if (d.vignette) { const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)'); c.fillStyle = g; c.fillRect(0, 0, W, H) }
  // amostra do fundo sob cada texto (antes de desenhar o texto) para checar contraste
  const checks: { id: string; contrast: number; mobilePx: number; chars: number }[] = []
  for (const L of d.layers) {
    const px = Math.round(L.size * W)
    c.font = `${L.font === 'Segoe UI' ? '700 ' : ''}${px}px "${L.font}"`
    const lines = (L.upper ? L.text.toUpperCase() : L.text).split('\n')
    const lw = Math.max(...lines.map((t) => c.measureText(t).width)), lh = px * 1.05
    const x = L.x * W, y = L.y * H
    const bx = L.align === 'center' ? x - lw / 2 : L.align === 'right' ? x - lw : x
    const by = y - px * 0.85
    const area = c.getImageData(Math.max(0, bx | 0), Math.max(0, by | 0), Math.max(1, Math.min(W - bx, lw) | 0), Math.max(1, Math.min(H - by, lh * lines.length) | 0)).data
    let r = 0, g = 0, b = 0, n = 0
    for (let i = 0; i < area.length; i += 16) { r += area[i]; g += area[i + 1]; b += area[i + 2]; n++ }
    const bg = L.box ? lum(...hex(L.box)) : lum(r / n, g / n, b / n)
    checks.push({ id: L.id, contrast: ratio(lum(...hex(L.color)), bg), mobilePx: px * (168 / W) * (d.format === '9:16' ? 1.8 : 1), chars: L.text.length })
    if (L.box) { c.fillStyle = L.box; c.fillRect(bx - px * 0.2, by - px * 0.15, lw + px * 0.4, lh * lines.length + px * 0.2) }
    c.textAlign = L.align; c.textBaseline = 'alphabetic'; c.lineJoin = 'round'
    lines.forEach((t, i) => {
      const ly = y + i * lh
      c.save()
      if (L.shadow) { c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = px * 0.15; c.shadowOffsetY = px * 0.05 }
      if (L.strokeW > 0) { c.strokeStyle = L.stroke; c.lineWidth = px * L.strokeW; c.strokeText(t, x, ly) }
      c.restore()
      c.fillStyle = L.color; c.fillText(t, x, ly)
    })
  }
  if (d.brand) {
    const px = Math.round(W * 0.025)
    c.font = `600 ${px}px "Segoe UI"`; c.textAlign = 'right'
    c.fillStyle = 'rgba(16,30,41,0.75)'; const w = c.measureText(d.brand).width
    c.fillRect(W - w - px * 1.6, H - px * 2.4, w + px * 1.2, px * 1.7)
    c.fillStyle = '#B99560'; c.fillText(d.brand, W - px, H - px * 1.15)
  }
  return checks
}

export function ThumbnailsPage() {
  const toast = useToast()
  const [variants, setVariants] = useState<Record<'A' | 'B', Design>>({ A: blank(), B: blank() })
  const [v, setV] = useState<'A' | 'B'>('A')
  const d = variants[v]
  const setD = useCallback((patch: Partial<Design>) => setVariants((x) => ({ ...x, [v]: { ...x[v], ...patch } })), [v])
  const [sel, setSel] = useState(0)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [frames, setFrames] = useState<{ path: string; url: string }[]>([])
  const [video, setVideo] = useState('')
  const [busy, setBusy] = useState(false)
  const [checks, setChecks] = useState<ReturnType<typeof render>>([])
  const [name, setName] = useState('thumb')
  const [episodeId, setEpisodeId] = useState('')
  const episodes = useData(() => call('listEpisodes'), [])
  const saved = useData(() => call('listThumbnails'), [])
  const canvas = useRef<HTMLCanvasElement>(null)
  const mobile = useRef<HTMLCanvasElement>(null)

  // carrega a imagem de fundo
  useEffect(() => {
    if (!d.bgPath) { setImg(null); return }
    let alive = true
    call('imageDataUrl', d.bgPath).then((url) => { const im = new Image(); im.onload = () => alive && setImg(im); im.src = url }).catch((e) => toast(e.message, 'err'))
    return () => { alive = false }
  }, [d.bgPath]) // eslint-disable-line react-hooks/exhaustive-deps
  // redesenha
  useEffect(() => {
    if (!canvas.current) return
    const draw = () => {
      setChecks(render(canvas.current!, d, img))
      const m = mobile.current!
      const [W, H] = SIZE[d.format]
      m.width = d.format === '16:9' ? 168 : 120; m.height = Math.round(m.width * H / W)
      m.getContext('2d')!.drawImage(canvas.current!, 0, 0, m.width, m.height)
    }
    if ('fonts' in document) void document.fonts.ready.then(draw); else draw()
  }, [d, img])

  const L = d.layers[sel]
  const setL = (patch: Partial<Layer>) => setD({ layers: d.layers.map((x, i) => (i === sel ? { ...x, ...patch } : x)) })

  const extract = async () => {
    setBusy(true)
    try {
      const j = await waitJob(await call('extractFrames', video, 12))
      if (j.status !== 'succeeded') throw new Error(j.error ?? 'Falhou.')
      const list: { path: string; url: string }[] = []
      for (const f of j.output.frames) list.push({ path: f.path, url: await call('imageDataUrl', f.path) })
      setFrames(list)
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }

  const save = async () => {
    try {
      const cv = canvas.current!
      const [W, H] = SIZE[d.format]
      const r = await call('saveThumbnail', { name: `${name}-${v}`, episodeId: episodeId || null, pngDataUrl: cv.toDataURL('image/png'), jpgDataUrl: cv.toDataURL('image/jpeg', 0.9), width: W, height: H, source: { variant: v, design: d } })
      saved.reload()
      toast(`Salvo: ${r.jpg ?? r.png}${r.warnings.length ? '. ' + r.warnings.join(' ') : ''}`, r.warnings.length ? 'info' : 'ok')
      void call('openPath', r.png)
    } catch (e: any) { toast(e.message, 'err') }
  }
  const loadSource = async (file: string) => {
    try { const s = await call('loadThumbnailSource', file); if (s?.design) { setD(s.design); setSel(0); toast('Fonte editável carregada.', 'ok') } } catch (e: any) { toast(e.message, 'err') }
  }

  const issues = checks.flatMap((c, i) => [
    c.contrast < 3 && `Texto ${i + 1}: contraste baixo (${c.contrast.toFixed(1)}:1). Use contorno, caixa ou escureça o fundo.`,
    c.mobilePx < 9 && `Texto ${i + 1}: fica com ~${c.mobilePx.toFixed(0)} px no celular. Aumente a fonte.`,
    c.chars > 28 && `Texto ${i + 1}: ${c.chars} caracteres. Thumbnails costumam ler melhor com poucas palavras.`
  ].filter(Boolean) as string[])

  return (
    <>
      <div className="page-head">
        <div><h1>Thumbnail Studio</h1><p>Composição local a partir de quadros do seu vídeo ou de imagens suas. Gera PNG + JPEG e salva a fonte editável.</p></div>
        <div className="row">
          {(['A', 'B'] as const).map((x) => <button key={x} className={`btn ${v === x ? '' : 'ghost'}`} onClick={() => { setV(x); setSel(0) }}>Variante {x}</button>)}
          <button className="btn ghost" title="Copiar a variante atual para a outra" onClick={() => setVariants((x) => ({ ...x, [v === 'A' ? 'B' : 'A']: JSON.parse(JSON.stringify(d)) }))}>Copiar para {v === 'A' ? 'B' : 'A'}</button>
        </div>
      </div>
      <section className="card stack" style={{ marginBottom: 16 }}>
        <div className="row wrap">
          <input className="input mono" readOnly value={video} placeholder="Vídeo para extrair quadros" style={{ flex: 1 }} />
          <button className="btn" onClick={async () => { const p = await call('pickMediaFile', 'video'); if (p) setVideo(p) }}><Icon name="film" size={16} /> Vídeo…</button>
          <button className="btn primary" disabled={!video || busy} onClick={extract}>{busy ? 'Extraindo…' : 'Extrair 12 quadros'}</button>
          <button className="btn" onClick={async () => { const p = await call('pickMediaFile', 'image'); if (p) setD({ bgPath: p }) }}><Icon name="image" size={16} /> Usar imagem…</button>
        </div>
        {frames.length > 0 && <div className="frames">{frames.map((f) => <button key={f.path} className={d.bgPath === f.path ? 'sel' : ''} onClick={() => setD({ bgPath: f.path })}><img src={f.url} alt="" /></button>)}</div>}
      </section>
      <div className="thumb-stage">
        <div className="stack">
          <canvas ref={canvas} className={`main-canvas ${d.format === '9:16' ? 'portrait' : ''}`} aria-label="Prévia da thumbnail" />
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div><div className="xs muted">Prévia no celular</div><canvas ref={mobile} style={{ border: '1px solid var(--line)', borderRadius: 4 }} /></div>
            <div className="stack small" style={{ gap: 4 }}>
              {issues.length ? issues.map((i) => <div key={i} className="error-text">• {i}</div>) : <div className="tag ok">Legibilidade ok (contraste ≥ 3:1, tamanho no celular)</div>}
            </div>
          </div>
        </div>
        <div className="stack">
          <section className="card stack small">
            <div className="row"><b>Formato</b>
              {(['16:9', '9:16'] as const).map((f) => <button key={f} className={`btn ${d.format === f ? '' : 'ghost'}`} onClick={() => setD({ format: f })}>{f}</button>)}</div>
            <label className="field">Zoom {d.zoom.toFixed(2)}<input type="range" min={1} max={3} step={0.01} value={d.zoom} onChange={(e) => setD({ zoom: Number(e.target.value) })} /></label>
            <div className="mini-grid">
              <label className="field">Mover X<input type="range" min={-0.5} max={0.5} step={0.01} value={d.ox} onChange={(e) => setD({ ox: Number(e.target.value) })} /></label>
              <label className="field">Mover Y<input type="range" min={-0.5} max={0.5} step={0.01} value={d.oy} onChange={(e) => setD({ oy: Number(e.target.value) })} /></label>
              <label className="field">Escurecer<input type="range" min={0} max={0.7} step={0.01} value={d.darken} onChange={(e) => setD({ darken: Number(e.target.value) })} /></label>
            </div>
            <label className="row"><input type="checkbox" checked={d.vignette} onChange={(e) => setD({ vignette: e.target.checked })} /> Vinheta</label>
            <label className="field">Marca (canto)<input className="input" value={d.brand} onChange={(e) => setD({ brand: e.target.value })} placeholder="ex.: PALITADAS" /></label>
          </section>
          <section className="card stack small">
            <div className="row between"><b>Textos</b><button className="btn ghost" onClick={() => { setD({ layers: [...d.layers, newLayer(d.layers.length)] }); setSel(d.layers.length) }}>+ texto</button></div>
            <div className="row wrap">{d.layers.map((x, i) => <button key={x.id} className={`btn ${i === sel ? '' : 'ghost'}`} onClick={() => setSel(i)}>{i + 1}</button>)}</div>
            {L && <div className="layer sel">
              <textarea className="input" value={L.text} onChange={(e) => setL({ text: e.target.value })} aria-label="Texto" style={{ minHeight: 50 }} />
              <div className="mini-grid">
                <label className="field">Tamanho<input type="range" min={0.02} max={0.25} step={0.005} value={L.size} onChange={(e) => setL({ size: Number(e.target.value) })} /></label>
                <label className="field">X<input type="range" min={0} max={1} step={0.005} value={L.x} onChange={(e) => setL({ x: Number(e.target.value) })} /></label>
                <label className="field">Y<input type="range" min={0.05} max={1} step={0.005} value={L.y} onChange={(e) => setL({ y: Number(e.target.value) })} /></label>
                <label className="field">Cor<input type="color" value={L.color} onChange={(e) => setL({ color: e.target.value })} /></label>
                <label className="field">Contorno<input type="color" value={L.stroke} onChange={(e) => setL({ stroke: e.target.value })} /></label>
                <label className="field">Espessura<input type="range" min={0} max={0.3} step={0.01} value={L.strokeW} onChange={(e) => setL({ strokeW: Number(e.target.value) })} /></label>
              </div>
              <div className="row wrap">
                <select className="input" style={{ width: 140 }} value={L.font} onChange={(e) => setL({ font: e.target.value })}>{FONTS.map((f) => <option key={f}>{f}</option>)}</select>
                <select className="input" style={{ width: 110 }} value={L.align} onChange={(e) => setL({ align: e.target.value as CanvasTextAlign })}><option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option></select>
                <label className="row"><input type="checkbox" checked={L.upper} onChange={(e) => setL({ upper: e.target.checked })} /> CAIXA ALTA</label>
                <label className="row"><input type="checkbox" checked={L.shadow} onChange={(e) => setL({ shadow: e.target.checked })} /> Sombra</label>
                <label className="row"><input type="checkbox" checked={!!L.box} onChange={(e) => setL({ box: e.target.checked ? '#B66D50' : null })} /> Caixa</label>
                {L.box && <input type="color" value={L.box} onChange={(e) => setL({ box: e.target.value })} aria-label="Cor da caixa" />}
              </div>
              {d.layers.length > 1 && <button className="btn danger" onClick={() => { setD({ layers: d.layers.filter((_, i) => i !== sel) }); setSel(0) }}>Remover texto</button>}
            </div>}
          </section>
          <section className="card stack small">
            <label className="field">Nome do arquivo<input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field">Vincular ao episódio (opcional)
              <select className="input" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)}><option value="">Nenhum</option>{episodes.data?.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
            <button className="btn primary" onClick={save}>Salvar variante {v} (PNG + JPEG)</button>
            {!!saved.data?.length && <details><summary className="muted" style={{ cursor: 'pointer' }}>Abrir fonte salva ({saved.data.length})</summary>
              {saved.data.map((s) => <button key={s.source} className="btn ghost" style={{ display: 'block', width: '100%', textAlign: 'left' }} onClick={() => loadSource(s.source)}>{s.name}</button>)}
            </details>}
          </section>
        </div>
      </div>
    </>
  )
}
