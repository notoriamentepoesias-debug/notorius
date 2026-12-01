import { Icon } from '../lib'

/** Painel da MAIA. Nesta fase o chat NÃO existe: o painel diz isso claramente em vez de simular respostas. */
export function MaiaPanel({ width, setWidth, onClose }: { width: number; setWidth: (n: number) => void; onClose: () => void }) {
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    const x0 = e.clientX, w0 = width
    const move = (ev: MouseEvent) => setWidth(Math.max(280, Math.min(560, w0 + (x0 - ev.clientX))))
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
  }
  return (
    <aside className="maia" style={{ width }} aria-label="MAIA">
      <div className="resize" onMouseDown={startResize} role="separator" aria-orientation="vertical" aria-label="Redimensionar painel" />
      <div className="maia-head">
        <div className="maia-avatar"><Icon name="spark" /></div>
        <div style={{ flex: 1 }}>
          <h2>MAIA</h2>
          <div className="xs muted">Assistente do Dourado Studio</div>
        </div>
        <span className="tag">Fase 4</span>
        <button className="icon-btn" onClick={onClose} aria-label="Fechar painel (Ctrl+M)"><Icon name="x" /></button>
      </div>
      <div className="maia-body">
        <div className="card small">
          <h3 style={{ marginBottom: 6 }}>O chat ainda não está ativo</h3>
          <p className="muted" style={{ margin: 0 }}>
            A MAIA (chat, memória por projeto, ferramentas e pesquisa opcional) será implementada na Fase 4.
            Nenhuma resposta é simulada aqui.
          </p>
        </div>
        <div className="small">
          <div className="muted xs" style={{ marginBottom: 6 }}>JÁ FUNCIONA NESTA VERSÃO</div>
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
            <li>Projetos, perfis e concorrentes por link</li>
            <li>Episódios com Kanban, checklist e histórico</li>
            <li>Arquivos vinculados por caminho e SHA-256</li>
            <li>Busca global (Ctrl+K)</li>
            <li>Backup automático e restauração verificada</li>
            <li>Ideias, bíblia de personagens, roteiros e metadados</li>
            <li>Legendas com Whisper local, cortes 9:16 e QA (FFmpeg)</li>
            <li>Importação de clipes do Cortador</li>
            <li>Thumbnail Studio (PNG/JPEG, variantes A/B)</li>
            <li>Calendário e pacote de publicação manual</li>
            <li>Prompts versionados e Skills Vault com revisão</li>
          </ul>
        </div>
        <div className="small muted">
          Atalhos: Ctrl+K busca · Ctrl+B menu · Ctrl+M este painel · Ctrl+1…9 páginas
        </div>
      </div>
      <div className="maia-input">
        <input className="input" disabled placeholder="Chat disponível na Fase 4" aria-label="Mensagem para MAIA (indisponível)" />
      </div>
    </aside>
  )
}
