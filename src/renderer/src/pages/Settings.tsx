import { useEffect, useState } from 'react'
import type { Settings } from '../../../shared/contracts'
import { call, useData, useToast } from '../lib'

const TZ = ['America/Sao_Paulo', 'America/Manaus', 'America/Fortaleza', 'America/Noronha', 'Europe/Berlin', 'Europe/Lisbon', 'UTC']

export function SettingsPage() {
  const toast = useToast()
  const s = useData(() => call('getSettings'), [])
  const info = useData(() => call('appInfo'), [])
  const [f, setF] = useState<Settings | null>(null)
  useEffect(() => { if (s.data) setF(s.data) }, [s.data])
  if (!f) return null
  const n = (k: keyof Settings) => (e: any) => setF({ ...f, [k]: Number(e.target.value) })

  return (
    <>
      <div className="page-head"><div><h1>Configurações</h1><p>Preferências locais. Nenhum dado sai deste computador.</p></div></div>
      <div className="grid cols-2">
        <section className="card stack">
          <h2>Geral</h2>
          <label className="field">Fuso horário padrão
            <select className="input" value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })}>
              {[...new Set([f.timezone, ...TZ])].map((t) => <option key={t}>{t}</option>)}
            </select>
            <span className="hint">Datas são guardadas em UTC e exibidas neste fuso.</span>
          </label>
        </section>
        <section className="card stack">
          <h2>Backups</h2>
          <div className="form-grid">
            <label className="field">Intervalo (horas)<input type="number" min={1} max={168} className="input" value={f.backupIntervalHours} onChange={n('backupIntervalHours')} /></label>
            <label className="field">Limite de disco (MB)<input type="number" min={50} className="input" value={f.backupMaxMB} onChange={n('backupMaxMB')} /></label>
            <label className="field">Manter automáticos<input type="number" min={1} className="input" value={f.backupHourlyKeep} onChange={n('backupHourlyKeep')} /></label>
            <label className="field">Manter diários<input type="number" min={1} className="input" value={f.backupDailyKeep} onChange={n('backupDailyKeep')} /></label>
          </div>
          <label className="field">Cópia para pasta externa (opcional)
            <div className="row">
              <input className="input" readOnly value={f.externalBackupDir ?? ''} placeholder="Desativado" />
              <button className="btn" onClick={async () => { const d = await call('pickExternalBackupDir').catch(() => null); if (d) setF({ ...f, externalBackupDir: d }) }}>Escolher…</button>
              {f.externalBackupDir && <button className="btn ghost" onClick={() => setF({ ...f, externalBackupDir: null })}>Remover</button>}
            </div>
            <span className="hint">Ex.: HD externo ou pendrive. Manuais nunca são apagados pelo limite de disco.</span>
          </label>
        </section>
        <section className="card stack">
          <h2>Mídia e legendas</h2>
          <label className="field">Pasta do FFmpeg (opcional)<input className="input mono" value={f.ffmpegDir ?? ''} placeholder="Detectar automaticamente (PATH ou Cortador)" onChange={(e) => setF({ ...f, ffmpegDir: e.target.value.trim() || null })} /></label>
          <label className="field">Pasta de saída do Cortador (opcional)<input className="input mono" value={f.cortadorOutputDir ?? ''} placeholder="D:\CortadorAutomatico\saida\cortes" onChange={(e) => setF({ ...f, cortadorOutputDir: e.target.value.trim() || null })} /></label>
          <div className="form-grid">
            <label className="field">Modelo Whisper<select className="input" value={f.whisperModel} onChange={(e) => setF({ ...f, whisperModel: e.target.value as 'base' | 'small' })}><option value="base">base (mais rápido)</option><option value="small">small (mais preciso)</option></select></label>
            <label className="field">Threads da transcrição<input type="number" min={1} max={16} className="input" value={f.whisperThreads} onChange={n('whisperThreads')} /></label>
          </div>
          <span className="hint">Tudo roda no seu PC. Nada é baixado automaticamente.</span>
        </section>
        <section className="card stack small">
          <h2>Diagnóstico</h2>
          <div><span className="muted">Versão: </span>{info.data?.version}</div>
          <div><span className="muted">Dados: </span><span className="mono">{info.data?.dataDir}</span></div>
          <div><span className="muted">Banco: </span><span className="mono">{info.data?.dbFile}</span></div>
          <div><span className="muted">Rede: </span>desativada nesta versão (todas as requisições externas são bloqueadas)</div>
        </section>
      </div>
      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <button className="btn primary" onClick={async () => { try { setF(await call('updateSettings', f)); toast('Configurações salvas.', 'ok') } catch (e: any) { toast(e.message, 'err') } }}>Salvar</button>
      </div>
    </>
  )
}
