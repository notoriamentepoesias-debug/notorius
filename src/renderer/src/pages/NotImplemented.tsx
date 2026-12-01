import { Icon } from '../lib'

export function NotImplemented({ label, phase, what, icon }: { label: string; phase: string; what: string; icon: string }) {
  return (
    <>
      <div className="page-head"><div><h1>{label}</h1><p>Módulo previsto para a {phase.replace('F', 'Fase ')}.</p></div></div>
      <div className="empty">
        <div style={{ color: 'var(--bronze)', marginBottom: 8 }}><Icon name={icon} size={28} /></div>
        <strong>Ainda não implementado</strong>
        {what}
        <div className="xs" style={{ marginTop: 10 }}>Esta página existe só para indicar o que vem a seguir. Ela não simula dados nem ações.</div>
      </div>
    </>
  )
}
