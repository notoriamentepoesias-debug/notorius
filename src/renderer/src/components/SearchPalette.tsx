import { useEffect, useState } from 'react'
import type { SearchHit } from '../../../shared/contracts'
import { call } from '../lib'
import type { Nav } from '../App'

const TYPE_LABEL: Record<string, string> = { project: 'Projeto', profile: 'Perfil', episode: 'Episódio', asset: 'Arquivo', idea: 'Ideia', character: 'Personagem', prompt: 'Prompt', skill: 'Skill' }

export function SearchPalette({ onClose, nav }: { onClose: () => void; nav: Nav }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [sel, setSel] = useState(0)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => {
      if (!q.trim()) { setHits([]); return }
      call('search', q).then((h) => { setHits(h); setSel(0); setErr(null) }).catch((e) => setErr(e.message))
    }, 120)
    return () => clearTimeout(t)
  }, [q])

  const open = (h: SearchHit) => {
    if (h.entityType === 'project' || h.entityType === 'profile') nav({ page: 'channels', projectId: h.projectId ?? undefined })
    else if (h.entityType === 'episode') nav({ page: 'episodes', episodeId: h.entityId, projectId: h.projectId ?? undefined })
    else if (h.entityType === 'idea' || h.entityType === 'character') nav({ page: 'ideas' })
    else if (h.entityType === 'prompt' || h.entityType === 'skill') nav({ page: 'prompts' })
    else if (h.entityType === 'asset') nav({ page: 'episodes', projectId: h.projectId ?? undefined })
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Busca global">
        <input autoFocus placeholder="Buscar… (Esc para fechar)" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)) }
            else if (e.key === 'Enter' && hits[sel]) open(hits[sel])
          }} aria-label="Termo de busca" />
        <ul>
          {err && <li className="error-text" style={{ padding: 10 }}>{err}</li>}
          {!err && q.trim() && hits.length === 0 && <li className="muted" style={{ padding: 10 }}>Nada encontrado para “{q}”.</li>}
          {!q.trim() && <li className="muted small" style={{ padding: 10 }}>Busca local em projetos, perfis, episódios e arquivos vinculados. Ignora acentos.</li>}
          {hits.map((h, i) => (
            <li key={h.entityType + h.entityId}>
              <button className={i === sel ? 'sel' : ''} onClick={() => open(h)} onMouseEnter={() => setSel(i)}>
                <span className="tag">{TYPE_LABEL[h.entityType] ?? h.entityType}</span>
                <span>{h.title}</span>
                <span className="muted xs" style={{ marginLeft: 'auto', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.snippet}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
