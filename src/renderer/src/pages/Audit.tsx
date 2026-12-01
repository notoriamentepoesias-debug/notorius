import { call, useData, fmtDate } from '../lib'

const ACTION: Record<string, string> = {
  create: 'Criou', update: 'Alterou', delete: 'Excluiu', archive: 'Arquivou', unarchive: 'Reativou', link: 'Vinculou', unlink: 'Desvinculou',
  backup: 'Backup', backup_failed: 'Falha de backup', restore: 'Restaurou'
}
const ENTITY: Record<string, string> = { project: 'projeto', profile: 'perfil', episode: 'episódio', asset: 'arquivo', settings: 'configurações', backup: '' }

export function AuditPage() {
  const { data } = useData(() => call('listAudit', 300), [])
  return (
    <>
      <div className="page-head"><div><h1>Auditoria</h1><p>Registro local de todas as alterações e operações do sistema (últimas 300).</p></div></div>
      {!data?.length ? <div className="empty"><strong>Sem registros</strong></div> : (
        <section className="card">
          <table className="table">
            <thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Detalhes</th></tr></thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id}>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(a.at)}</td>
                  <td>{a.actor}</td>
                  <td>{ACTION[a.action] ?? a.action} {ENTITY[a.entityType] ?? a.entityType}</td>
                  <td className="mono muted">{a.details !== '{}' ? a.details : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  )
}
