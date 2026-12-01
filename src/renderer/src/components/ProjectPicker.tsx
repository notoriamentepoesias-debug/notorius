import { useEffect } from 'react'
import { call, useData } from '../lib'

/** Seletor de projeto reutilizável; escolhe o primeiro automaticamente. */
export function ProjectPicker({ value, onChange, allowAll = false }: { value: string; onChange: (id: string) => void; allowAll?: boolean }) {
  const { data } = useData(() => call('listProjects'), [])
  useEffect(() => { if (!allowAll && !value && data?.[0]) onChange(data[0].id) }, [data, value, allowAll, onChange])
  return (
    <select className="input" style={{ width: 200 }} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Projeto">
      {allowAll && <option value="">Todos os projetos</option>}
      {data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  )
}
