import { useState } from 'react'
import type { BackupPreview } from '../../../shared/contracts'
import { call, useData, useToast, Icon, Modal, fmtDate, fmtBytes } from '../lib'

const KIND: Record<string, string> = { auto: 'Automático', daily: 'Diário', manual: 'Manual', 'pre-restore': 'Antes de restaurar' }
const TABLE: Record<string, string> = { projects: 'Projetos', profiles: 'Perfis', episodes: 'Episódios', assets: 'Arquivos', audit_log: 'Registros de auditoria' }

export function BackupsPage() {
  const toast = useToast()
  const list = useData(() => call('listBackups'), [])
  const info = useData(() => call('appInfo'), [])
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<BackupPreview | null>(null)
  const [confirm, setConfirm] = useState('')

  return (
    <>
      <div className="page-head">
        <div><h1>Backups</h1><p>Backup automático a cada alteração (agrupado) e periódico, com verificação SHA-256 e integridade. Sem nuvem.</p></div>
        <button className="btn primary" disabled={busy} onClick={async () => {
          setBusy(true)
          try { const b = await call('createBackup'); toast(`Backup criado e verificado (${fmtBytes(b.size)}).`, 'ok'); list.reload() } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
        }}><Icon name="cloud" size={16} /> Fazer backup agora</button>
      </div>
      {info.data?.backupError && <div className="card error-text" style={{ marginBottom: 16 }}>Último erro de backup: {info.data.backupError}</div>}
      <div className="small muted" style={{ marginBottom: 12 }}>Pasta: <span className="mono">{info.data?.backupDir}</span></div>
      {!list.data?.length ? <div className="empty"><strong>Nenhum backup ainda</strong>O primeiro backup automático é criado ao abrir o app.</div> : (
        <section className="card">
          <table className="table">
            <thead><tr><th>Data</th><th>Tipo</th><th>Tamanho</th><th>Verificado</th><th /></tr></thead>
            <tbody>
              {list.data.map((b) => (
                <tr key={b.file}>
                  <td>{fmtDate(b.createdAt)}<div className="mono muted">{b.file}</div></td>
                  <td>{KIND[b.kind] ?? b.kind}</td>
                  <td>{fmtBytes(b.size)}</td>
                  <td>{b.verified ? <span className="tag ok">sha256 ok</span> : <span className="tag err">sem manifesto</span>}</td>
                  <td><button className="btn" onClick={async () => { setConfirm(''); try { setPreview(await call('previewBackup', b.file)) } catch (e: any) { toast(e.message, 'err') } }}>Restaurar…</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {preview && (
        <Modal title="Restaurar backup" onClose={() => setPreview(null)}
          actions={<><button className="btn ghost" onClick={() => setPreview(null)}>Cancelar</button>
            <button className="btn danger" disabled={!preview.ok || confirm !== 'RESTAURAR' || busy} onClick={async () => {
              setBusy(true)
              try { const r = await call('restoreBackup', preview.file, confirm); toast(`Restaurado. Estado anterior salvo em ${r.safetyBackup}.`, 'ok'); setPreview(null); setTimeout(() => location.reload(), 800) }
              catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
            }}>Restaurar</button></>}>
          {!preview.ok ? <div className="error-text">Este backup não passou na verificação: {preview.error}. Ele não pode ser restaurado.</div> : (
            <div className="stack">
              <div className="row"><span className="tag ok">Integridade ok</span><span className="tag ok">SHA-256 confere</span></div>
              <p className="small" style={{ margin: 0 }}>Conteúdo do backup <span className="mono">{preview.file}</span>{preview.createdAt && <> (última alteração registrada: {fmtDate(preview.createdAt)})</>}:</p>
              <table className="table"><tbody>{Object.entries(preview.counts).map(([k, v]) => <tr key={k}><td>{TABLE[k] ?? k}</td><td>{v}</td></tr>)}</tbody></table>
              <p className="small muted" style={{ margin: 0 }}>Os dados atuais serão substituídos. Antes disso, um backup do estado atual é criado automaticamente. Arquivos de mídia no disco não são afetados.</p>
              <label className="field">Digite RESTAURAR para confirmar<input className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoFocus /></label>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
