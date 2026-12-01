import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, promises as fsp, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { DB } from '../db/database'
import type { Store } from './store'
import { sha256File } from './store'
import type { JobManager, JobCtx } from '../jobs/jobs'
import { toSrt, toVtt, validateSegments, parseSrt, type Segment } from '../../shared/production'

const now = () => new Date().toISOString()
type Row = Record<string, any>

export interface Probe {
  duration: number | null; width: number | null; height: number | null; fps: number | null
  vcodec: string | null; acodec: string | null; hasAudio: boolean; size: number; bitrate: number | null
}
export interface Tools {
  ffmpeg: string | null; ffprobe: string | null; ffmpegSource: string
  python: string | null; whisperModels: Record<string, string>; whisperSource: string
  cortadorExe: string | null; cortadorOutput: string | null; blender: { version: string; exe: string }[]
  problems: string[]
}

/** Presets técnicos de QA. Valores editáveis no futuro; marcados como não verificados oficialmente. */
export const QA_PRESETS = {
  'youtube-longo': { label: 'YouTube (longo)', minW: 1280, minH: 720, maxSeconds: 12 * 3600, vertical: false },
  'youtube-shorts': { label: 'YouTube Shorts', minW: 720, minH: 1280, maxSeconds: 180, vertical: true },
  'tiktok': { label: 'TikTok', minW: 720, minH: 1280, maxSeconds: 600, vertical: true },
  'instagram-reels': { label: 'Instagram Reels', minW: 720, minH: 1280, maxSeconds: 180, vertical: true },
  'kwai': { label: 'Kwai', minW: 720, minH: 1280, maxSeconds: 600, vertical: true }
} as const
export type QaPreset = keyof typeof QA_PRESETS

const CutInput = z.object({
  src: z.string().min(3).max(1024), start: z.number().min(0), end: z.number().positive(),
  vertical: z.boolean().default(false), transcriptId: z.string().uuid().nullable().default(null), label: z.string().max(120).default('corte')
})

function safeName(s: string) { return s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'arquivo' }
async function uniquePath(dir: string, base: string, ext: string) {
  await fsp.mkdir(dir, { recursive: true })
  for (let i = 0; i < 1000; i++) {
    const p = path.join(dir, `${base}${i ? '-' + i : ''}${ext}`)
    if (!existsSync(p)) return p
  }
  throw new Error('Não foi possível gerar nome de saída único.')
}

export class Media {
  private toolsCache: Tools | null = null
  constructor(private db: () => DB, private store: () => Store, private jobs: JobManager, public workspace: string, private workersDir: string) {}

  // ---------- Diagnóstico de dependências ----------
  tools(refresh = false): Tools {
    if (this.toolsCache && !refresh) return this.toolsCache
    const s = this.store().getSettings()
    const problems: string[] = []
    const local = process.env.LOCALAPPDATA ?? ''
    const cortadorDir = s.cortadorProgramDir || path.join(local, 'Programs', 'CortadorAutomatico')
    const cortadorExe = existsSync(path.join(cortadorDir, 'CortadorAutomatico.exe')) ? path.join(cortadorDir, 'CortadorAutomatico.exe') : null

    // FFmpeg: configuração → PATH → Cortador
    let ffmpeg: string | null = null, ffprobe: string | null = null, ffmpegSource = 'não encontrado'
    const tryDir = (d: string | null | undefined, src: string) => {
      if (ffmpeg || !d) return
      const a = path.join(d, 'ffmpeg.exe'), b = path.join(d, 'ffprobe.exe')
      if (existsSync(a) && existsSync(b)) { ffmpeg = a; ffprobe = b; ffmpegSource = src }
    }
    tryDir(s.ffmpegDir, 'configurado')
    if (!ffmpeg) {
      try {
        const w = execFileSync('where.exe', ['ffmpeg'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).filter(Boolean)
        for (const p of w) tryDir(path.dirname(p), 'PATH do sistema')
      } catch { /* não está no PATH */ }
    }
    tryDir(path.join(cortadorDir, 'runtime', 'ffmpeg'), 'Cortador Automático')
    if (!ffmpeg) problems.push('FFmpeg não encontrado. Instale (ex.: winget install Gyan.FFmpeg) ou informe a pasta em Configurações.')

    // Whisper: Python + modelos do Cortador (somente leitura)
    let python: string | null = null, whisperSource = 'indisponível'
    const whisperModels: Record<string, string> = {}
    const py = path.join(cortadorDir, 'runtime', 'python', 'python.exe')
    if (existsSync(py)) {
      try {
        execFileSync(py, ['-I', '-c', 'import faster_whisper, ctranslate2'], { windowsHide: true, timeout: 60000 })
        python = py; whisperSource = 'Python + faster-whisper do Cortador Automático (somente leitura)'
      } catch { problems.push('O Python do Cortador existe, mas faster-whisper não carregou.') }
    }
    for (const base of [path.join(cortadorDir, 'modelos'), path.join(cortadorDir, 'app', 'modelos')]) {
      for (const size of ['base', 'small']) {
        if (whisperModels[size]) continue
        const snaps = path.join(base, `models--Systran--faster-whisper-${size}`, 'snapshots')
        try {
          for (const snap of readdirSync(snaps)) if (existsSync(path.join(snaps, snap, 'model.bin'))) { whisperModels[size] = path.join(snaps, snap); break }
        } catch { /* ausente */ }
      }
    }
    if (!python) problems.push('Transcrição offline indisponível: Cortador Automático (com faster-whisper) não encontrado.')
    else if (!Object.keys(whisperModels).length) problems.push('Nenhum modelo Whisper local encontrado. O download de modelos exige sua autorização.')

    const blender: Tools['blender'] = []
    const bf = 'C:\\Program Files\\Blender Foundation'
    try {
      for (const d of readdirSync(bf)) {
        const exe = path.join(bf, d, 'blender.exe')
        if (existsSync(exe)) blender.push({ version: d.replace(/^Blender\s*/, ''), exe })
      }
    } catch { /* sem Blender */ }

    const outDir = s.cortadorOutputDir || 'D:\\CortadorAutomatico\\saida\\cortes'
    this.toolsCache = { ffmpeg, ffprobe, ffmpegSource, python, whisperModels, whisperSource, cortadorExe, cortadorOutput: existsSync(outDir) ? outDir : null, blender, problems }
    return this.toolsCache
  }
  private need(kind: 'ffmpeg' | 'whisper') {
    const t = this.tools()
    if (kind === 'ffmpeg' && (!t.ffmpeg || !t.ffprobe)) throw new Error('FFmpeg indisponível. Veja Mídia → Diagnóstico.')
    if (kind === 'whisper' && (!t.python || !Object.keys(t.whisperModels).length)) throw new Error('Transcrição indisponível. Veja Mídia → Diagnóstico.')
    return t
  }
  private async checkInput(p: string) {
    if (!path.isAbsolute(p)) throw new Error('Caminho deve ser absoluto.')
    const st = await fsp.stat(p).catch(() => null)
    if (!st?.isFile()) throw new Error('Arquivo de entrada não encontrado.')
    return path.resolve(p)
  }
  /** Garante que a saída nunca é o arquivo original. */
  private assertNotSame(src: string, out: string) {
    if (path.resolve(src).toLowerCase() === path.resolve(out).toLowerCase()) throw new Error('A saída não pode sobrescrever o original.')
  }

  // ---------- Análise ----------
  async probe(file: string): Promise<Probe> {
    const t = this.need('ffmpeg')
    const p = await this.checkInput(file)
    const out = execFileSync(t.ffprobe!, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', p], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 20e6 })
    const j = JSON.parse(out)
    const v = j.streams?.find((s: any) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1)
    const a = j.streams?.find((s: any) => s.codec_type === 'audio')
    const fr = v?.avg_frame_rate?.split('/').map(Number)
    return {
      duration: j.format?.duration ? Number(j.format.duration) : null, width: v?.width ?? null, height: v?.height ?? null,
      fps: fr && fr[1] ? Math.round((fr[0] / fr[1]) * 100) / 100 : null, vcodec: v?.codec_name ?? null, acodec: a?.codec_name ?? null,
      hasAudio: !!a, size: Number(j.format?.size ?? statSync(p).size), bitrate: j.format?.bit_rate ? Number(j.format.bit_rate) : null
    }
  }

  /** Converte progresso do ffmpeg (-progress pipe:1) em fração. */
  private ffProgress(ctx: JobCtx, total: number | null) {
    return (line: string) => {
      const m = /^out_time_(?:us|ms)=(\d+)/.exec(line)
      if (m && total) ctx.progress(Number(m[1]) / 1e6 / total)
    }
  }

  /** Extrai N quadros distribuídos (para escolher thumbnail). */
  extractFrames(src: string, count = 8, width = 1280) {
    const t = this.need('ffmpeg')
    return this.jobs.enqueue('frames', `Quadros de ${path.basename(src)}`, { src, count }, async (ctx) => {
      const p = await this.checkInput(src)
      const info = await this.probe(p)
      if (!info.duration) throw new Error('Duração desconhecida.')
      const dir = path.join(this.workspace, 'quadros', `${safeName(path.parse(p).name)}-${Date.now()}`)
      await fsp.mkdir(dir, { recursive: true })
      const n = Math.max(1, Math.min(48, count))
      const frames: { time: number; path: string }[] = []
      for (let i = 0; i < n; i++) {
        const time = Math.round(((i + 0.5) / n) * info.duration * 100) / 100
        const out = path.join(dir, `quadro-${String(i + 1).padStart(2, '0')}-${time.toFixed(2)}s.jpg`)
        await ctx.run(t.ffmpeg!, ['-hide_banner', '-loglevel', 'error', '-ss', String(time), '-i', p, '-frames:v', '1', '-vf', `scale='min(${width},iw)':-2`, '-q:v', '3', '-n', out])
        frames.push({ time, path: out })
        ctx.progress((i + 1) / n)
      }
      return { dir, frames, duration: info.duration }
    })
  }

  /** Corte com FFmpeg, opcionalmente 9:16 e com legenda queimada. Sempre gera arquivo novo. */
  cut(input: unknown) {
    const c = CutInput.parse(input)
    if (c.end <= c.start) throw new Error('O fim deve ser maior que o início.')
    if (c.end - c.start > 3 * 3600) throw new Error('Corte longo demais.')
    const t = this.need('ffmpeg')
    return this.jobs.enqueue('cut', `Corte ${c.label}`, c, async (ctx) => {
      const p = await this.checkInput(c.src)
      const out = await uniquePath(path.join(this.workspace, 'cortes'), `${safeName(path.parse(p).name)}-${safeName(c.label)}-${Math.round(c.start)}s`, '.mp4')
      this.assertNotSame(p, out)
      const filters: string[] = []
      if (c.vertical) filters.push("crop='min(iw,ih*9/16)':'min(ih,iw*16/9)'", 'scale=1080:1920:force_original_aspect_ratio=decrease', 'pad=1080:1920:(ow-iw)/2:(oh-ih)/2', 'setsar=1')
      let cwd: string | undefined
      if (c.transcriptId) {
        // legenda do trecho, com tempos deslocados para começar em 0
        const segs = this.getTranscript(c.transcriptId).segments
          .filter((s) => s.end > c.start && s.start < c.end)
          .map((s) => ({ start: Math.max(0, s.start - c.start), end: Math.min(c.end, s.end) - c.start, text: s.text }))
        const srt = path.join(path.dirname(out), path.parse(out).name + '.srt')
        await fsp.writeFile(srt, '\uFEFF' + toSrt(segs), 'utf8')
        cwd = path.dirname(srt) // filtro subtitles recebe só o nome do arquivo (evita escapar "C:")
        filters.push(`subtitles=${path.basename(srt)}:force_style='FontName=Arial,FontSize=${c.vertical ? 14 : 18},Outline=2,Shadow=0,MarginV=${c.vertical ? 60 : 30}'`)
      }
      const args = ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-ss', String(c.start), '-to', String(c.end), '-i', p]
      if (filters.length) args.push('-vf', filters.join(','))
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-n', out)
      await ctx.run(t.ffmpeg!, args, { cwd, onLine: this.ffProgress(ctx, c.end - c.start) })
      return { output: out, source: p, start: c.start, end: c.end, vertical: c.vertical, subtitled: !!c.transcriptId }
    })
  }

  // ---------- Transcrição / SRT ----------
  transcribe(src: string, language: 'pt' | 'de' | 'en' | 'es' | 'auto', episodeId: string | null = null) {
    const t = this.need('whisper')
    const s = this.store().getSettings()
    const size = t.whisperModels[s.whisperModel] ? s.whisperModel : Object.keys(t.whisperModels)[0]
    const script = path.join(this.workersDir, 'transcribe.py')
    if (!existsSync(script)) throw new Error('Worker de transcrição ausente na instalação.')
    return this.jobs.enqueue('transcribe', `Transcrição (${size}) de ${path.basename(src)}`, { src, language, size }, async (ctx) => {
      const p = await this.checkInput(src)
      const outJson = path.join(this.workspace, 'tmp', `${randomUUID()}.json`)
      await fsp.mkdir(path.dirname(outJson), { recursive: true })
      try {
        await ctx.run(t.python!, ['-I', script, p, t.whisperModels[size], language, outJson, String(s.whisperThreads)], {
          onLine: (l) => { try { const j = JSON.parse(l); if (typeof j.progress === 'number') ctx.progress(j.progress) } catch { /* linha não-JSON */ } }
        })
        const r = JSON.parse(await fsp.readFile(outJson, 'utf8'))
        const id = randomUUID()
        const sha = await sha256File(p)
        this.db().prepare('INSERT INTO transcripts(id,source_path,source_sha256,episode_id,language,model,segments,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(id, p, sha, episodeId, r.language ?? language, `faster-whisper-${size}`, JSON.stringify(r.segments), now(), now())
        this.store().audit('transcribe', 'transcript', id, { model: size, segments: r.segments.length })
        return { transcriptId: id, segments: r.segments.length, language: r.language, duration: r.duration }
      } finally { await fsp.rm(outJson, { force: true }); await fsp.rm(outJson + '.tmp', { force: true }) }
    })
  }
  listTranscripts() {
    return (this.db().prepare('SELECT id, source_path, language, model, edited, created_at, updated_at, json_array_length(segments) n FROM transcripts ORDER BY created_at DESC LIMIT 200').all() as Row[])
      .map((r) => ({ id: r.id as string, sourcePath: r.source_path as string, language: r.language as string, model: r.model as string, edited: !!r.edited, segments: r.n as number, createdAt: r.created_at as string }))
  }
  getTranscript(id: string) {
    const r = this.db().prepare('SELECT * FROM transcripts WHERE id=?').get(id) as Row | undefined
    if (!r) throw new Error('Transcrição não encontrada.')
    return { id: r.id as string, sourcePath: r.source_path as string, language: r.language as string, model: r.model as string, segments: JSON.parse(r.segments) as Segment[] }
  }
  saveTranscript(id: string, segments: Segment[]) {
    const segs = z.array(z.object({ start: z.number().min(0), end: z.number().min(0), text: z.string().max(2000) })).max(20000).parse(segments)
    const errs = validateSegments(segs)
    if (errs.length) throw new Error(errs.slice(0, 5).join(' '))
    const r = this.db().prepare('UPDATE transcripts SET segments=?, edited=1, updated_at=? WHERE id=?').run(JSON.stringify(segs), now(), id)
    if (!r.changes) throw new Error('Transcrição não encontrada.')
    this.store().audit('edit', 'transcript', id, { segments: segs.length })
  }
  async importSrt(file: string, language = 'pt') {
    const p = await this.checkInput(file)
    const segs = parseSrt(await fsp.readFile(p, 'utf8'))
    if (!segs.length) throw new Error('Nenhuma legenda válida no arquivo.')
    const id = randomUUID()
    this.db().prepare('INSERT INTO transcripts(id,source_path,source_sha256,language,model,segments,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, p, await sha256File(p), language, 'importado', JSON.stringify(segs), now(), now())
    return id
  }
  /** Exporta SRT/VTT/TXT em UTF-8 para a pasta de legendas (nunca ao lado do original). */
  async exportTranscript(id: string, format: 'srt' | 'vtt' | 'txt') {
    const tr = this.getTranscript(id)
    const body = format === 'srt' ? toSrt(tr.segments) : format === 'vtt' ? toVtt(tr.segments) : tr.segments.map((s) => s.text).join('\n')
    const out = await uniquePath(path.join(this.workspace, 'legendas'), `${safeName(path.parse(tr.sourcePath).name)}.${tr.language}`, '.' + format)
    await fsp.writeFile(out, format === 'srt' ? '\uFEFF' + body : body, 'utf8')
    return out
  }
  /** Cópia do vídeo com legenda queimada. */
  burnSubtitles(transcriptId: string) {
    const tr = this.getTranscript(transcriptId)
    return this.probe(tr.sourcePath).then((info) => this.cut({ src: tr.sourcePath, start: 0, end: info.duration ?? 1, transcriptId, label: 'legendado' }))
  }

  // ---------- QA técnico ----------
  qaCheck(file: string, preset: QaPreset) {
    const t = this.need('ffmpeg')
    const P = QA_PRESETS[preset]
    if (!P) throw new Error('Preset desconhecido.')
    return this.jobs.enqueue('qa', `QA ${P.label}: ${path.basename(file)}`, { file, preset }, async (ctx) => {
      const p = await this.checkInput(file)
      const info = await this.probe(p)
      const items: { check: string; status: 'ok' | 'aviso' | 'falha'; detail: string }[] = []
      const add = (check: string, ok: boolean | null, detail: string, warnOnly = false) => items.push({ check, status: ok === null ? 'aviso' : ok ? 'ok' : warnOnly ? 'aviso' : 'falha', detail })
      add('Vídeo presente', !!info.vcodec, info.vcodec ?? 'nenhuma trilha de vídeo')
      const w = info.width ?? 0, h = info.height ?? 0
      const portrait = h > w
      add('Orientação', P.vertical === portrait, `${w}×${h} (${portrait ? 'vertical' : 'horizontal'}); esperado ${P.vertical ? 'vertical 9:16' : 'horizontal 16:9'}`, true)
      add('Resolução mínima', Math.min(w, h) >= Math.min(P.minW, P.minH) && Math.max(w, h) >= Math.max(P.minW, P.minH), `${w}×${h}; mínimo sugerido ${P.minW}×${P.minH}`)
      add('Duração', info.duration !== null && info.duration <= P.maxSeconds, `${info.duration?.toFixed(1) ?? '?'} s; limite configurado ${P.maxSeconds} s`)
      add('Áudio presente', info.hasAudio, info.acodec ?? 'sem trilha de áudio', true)
      if (info.hasAudio) {
        const out = await ctx.run(t.ffmpeg!, ['-hide_banner', '-nostats', '-i', p, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], { timeoutMs: 15 * 60_000, captureStderr: true })
          .catch(() => '')
                const m = /max_volume:\s*(-?[\d.]+) dB/.exec(out)
        add('Áudio não silencioso', m ? Number(m[1]) > -50 : null, m ? `pico ${m[1]} dB` : 'não avaliado')
      }
      add('Formato do arquivo', ['h264', 'hevc', 'vp9', 'av1'].includes(info.vcodec ?? ''), `vídeo ${info.vcodec}, áudio ${info.acodec ?? '—'}`, true)
      ctx.progress(1)
      return { preset, label: P.label, probe: info, items, note: 'Checagem técnica. Não verifica direitos autorais; isso exige revisão humana.' }
    })
  }

  // ---------- Cortador Automático (pasta de saída monitorada) ----------
  cortadorSessions() {
    const out = this.tools().cortadorOutput
    if (!out) return []
    return readdirSync(out, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
      const dir = path.join(out, d.name)
      const mp4 = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.mp4'))
      const imported = this.db().prepare('SELECT COUNT(*) n FROM clips WHERE session=?').get(d.name) as Row
      return { session: d.name, dir, clips: mp4.length, imported: imported.n as number, modifiedAt: statSync(dir).mtime.toISOString() }
    }).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
  }
  /** Importa clipes por referência (caminho + SHA-256). Não copia nem altera os arquivos. */
  importCortadorSession(session: string, projectId: string | null) {
    const out = this.tools().cortadorOutput
    if (!out) throw new Error('Pasta de saída do Cortador não encontrada.')
    if (!/^[\w .()\-À-ú]+$/.test(session)) throw new Error('Sessão inválida.')
    const dir = path.join(out, session)
    return this.jobs.enqueue('cortador-import', `Importar cortes: ${session}`, { session }, async (ctx) => {
      const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.mp4'))
      let added = 0
      for (let i = 0; i < files.length; i++) {
        if (ctx.signal.aborted) throw new Error('Cancelado.')
        const f = path.join(dir, files[i])
        if (this.db().prepare('SELECT 1 FROM clips WHERE path=?').get(f)) continue
        const base = files[i].slice(0, -4)
        const m = /^clipe-(\d+)-nota(\d+)-(.*)$/i.exec(base)
        const srt = path.join(dir, base + '.srt'), jpg = path.join(dir, base + '.jpg')
        const st = statSync(f)
        this.db().prepare(`INSERT INTO clips(id,source,session,path,sha256,size,title,score,srt_path,thumb_path,project_id,origin_note,imported_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), 'cortador', session, f, await sha256File(f), st.size,
          m ? m[3].replace(/-/g, ' ').trim() : base, m ? Number(m[2]) : null, existsSync(srt) ? srt : null, existsSync(jpg) ? jpg : null,
          projectId, 'Gerado pelo Cortador Automático. Confirme a autorização/titularidade do material de origem antes de publicar.', now())
        added++
        ctx.progress((i + 1) / files.length)
      }
      this.store().audit('import', 'clips', null, { session, added })
      return { added, total: files.length }
    })
  }
  listClips(projectId?: string) {
    const rows = (projectId ? this.db().prepare('SELECT * FROM clips WHERE project_id=? ORDER BY session DESC, path').all(projectId)
      : this.db().prepare('SELECT * FROM clips ORDER BY session DESC, path').all()) as Row[]
    return rows.map((r) => ({
      id: r.id as string, session: r.session as string, path: r.path as string, title: r.title as string, score: r.score as number | null,
      srtPath: r.srt_path as string | null, thumbPath: r.thumb_path as string | null, size: r.size as number, projectId: r.project_id as string | null,
      episodeId: r.episode_id as string | null, missing: !existsSync(r.path), originNote: r.origin_note as string
    }))
  }
  setClipProject(id: string, projectId: string | null) {
    this.db().prepare('UPDATE clips SET project_id=? WHERE id=?').run(projectId, id)
  }

  /** Lê imagem pequena como data URL (para pré-visualização/composição no renderer). Limite de 15 MB. */
  async imageDataUrl(file: string) {
    const p = await this.checkInput(file)
    const ext = path.extname(p).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : null
    if (!mime) throw new Error('Formato de imagem não suportado (PNG, JPG, WEBP).')
    const st = await fsp.stat(p)
    if (st.size > 15 * 1024 * 1024) throw new Error('Imagem grande demais (máx. 15 MB).')
    return `data:${mime};base64,${(await fsp.readFile(p)).toString('base64')}`
  }
}
