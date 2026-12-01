import { EPISODE_STATUS, STATUS_LABEL, PLATFORM_LABEL } from '../../../shared/contracts'
import { call, useData, Icon, fmtDay } from '../lib'
import type { Nav } from '../App'

export function Dashboard({ nav }: { nav: Nav }) {
  const { data, error } = useData(() => call('dashboard'))
  const totals = (data ?? []).reduce((a, d) => {
    for (const [k, v] of Object.entries(d.episodesByStatus)) a[k] = (a[k] ?? 0) + v
    return a
  }, {} as Record<string, number>)
  const active = EPISODE_STATUS.filter((s) => s !== 'publicado' && s !== 'arquivado').reduce((a, s) => a + (totals[s] ?? 0), 0)
  const upcoming = (data ?? []).flatMap((d) => d.upcoming.map((u) => ({ ...u, project: d.project.name, projectId: d.project.id }))).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6)

  return (
    <div data-testid="dashboard">
      <div className="page-head">
        <div>
          <h1>Panorama dos canais</h1>
          <p>Dados locais. Inscritos, views e monetização aparecem quando a conexão oficial for configurada (Fase 3).</p>
        </div>
        <button className="btn primary" onClick={() => nav({ page: 'episodes' })}><Icon name="plus" size={16} /> Novo episódio</button>
      </div>
      {error && <div className="error-text">{error}</div>}
      {data && data.length === 0 && (
        <div className="empty"><strong>Nenhum projeto ativo</strong>Crie um projeto em Canais e perfis.</div>
      )}
      <div className="grid cols-2">
        {data?.map((d) => {
          const own = d.profiles.filter((p) => p.ownership === 'own')
          const comp = d.profiles.filter((p) => p.ownership === 'competitor').reduce((a, p) => a + p.count, 0)
          const eps = Object.values(d.episodesByStatus).reduce((a, b) => a + b, 0)
          return (
            <section key={d.project.id} className="card proj-card" aria-label={d.project.name}>
              <div className="proj-head">
                <div className="monogram">{d.project.name[0]}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2>{d.project.name}</h2>
                  <div className="small muted">{d.project.niche || 'Nicho não definido'} · {d.project.language}</div>
                </div>
                <button className="icon-btn" onClick={() => nav({ page: 'channels', projectId: d.project.id })} aria-label={`Abrir ${d.project.name}`}><Icon name="chevR" /></button>
              </div>
              <div className="row wrap">
                {d.project.platforms.length
                  ? d.project.platforms.map((p) => <span key={p} className="tag aegean">{PLATFORM_LABEL[p]}</span>)
                  : <span className="tag terra">Plataformas a configurar</span>}
              </div>
              <div className="kv">
                <div><b>{own.reduce((a, p) => a + p.count, 0)}</b><span>Perfis próprios</span></div>
                <div><b>{comp}</b><span>Concorrentes</span></div>
                <div><b>{eps}</b><span>Episódios</span></div>
              </div>
              <div className="row between small">
                <span className="unavailable">Inscritos / views: indisponível</span>
                <span className="unavailable">Monetização: indisponível</span>
              </div>
              <div className="row small">
                <Icon name="calendar" size={16} />
                {d.upcoming[0]
                  ? <span>Próximo prazo: <b>{d.upcoming[0].title}</b> · {fmtDay(d.upcoming[0].dueDate)}</span>
                  : <span className="muted">Nenhum prazo definido</span>}
              </div>
            </section>
          )
        })}
      </div>

      <div className="grid cols-2" style={{ marginTop: 'var(--s4)' }}>
        <section className="card">
          <div className="row between" style={{ marginBottom: 12 }}><h2>Fluxo de produção</h2><span className="muted xs">{active} em andamento</span></div>
          <div className="stack" style={{ gap: 8 }}>
            {EPISODE_STATUS.map((s) => {
              const n = totals[s] ?? 0
              const max = Math.max(1, ...Object.values(totals))
              return (
                <div key={s} className="row small" style={{ gap: 12 }}>
                  <span style={{ width: 80 }} className="muted">{STATUS_LABEL[s]}</span>
                  <div style={{ flex: 1, height: 8, background: 'var(--ocean)', borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{ width: `${(n / max) * 100}%`, height: '100%', background: s === 'publicado' ? 'var(--ok)' : 'var(--bronze)' }} />
                  </div>
                  <span style={{ width: 24, textAlign: 'right' }}>{n}</span>
                </div>
              )
            })}
          </div>
        </section>
        <section className="card">
          <h2 style={{ marginBottom: 12 }}>Próximos prazos</h2>
          {upcoming.length === 0
            ? <div className="empty small"><strong>Sem prazos</strong>Defina uma data-limite nos episódios para vê-los aqui.</div>
            : <table className="table"><tbody>
              {upcoming.map((u) => (
                <tr key={u.id} style={{ cursor: 'pointer' }} onClick={() => nav({ page: 'episodes', episodeId: u.id, projectId: u.projectId })}>
                  <td style={{ width: 90 }}>{fmtDay(u.dueDate)}</td><td>{u.title}</td><td className="muted">{u.project}</td>
                </tr>
              ))}
            </tbody></table>}
        </section>
      </div>
    </div>
  )
}
