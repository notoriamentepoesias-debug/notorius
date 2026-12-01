# STATUS

**Fase atual:** F2 Produção local: **concluída e testada** (27/11/2026). F1 Fundação concluída antes. Próxima: **F3 Integrações oficiais**.

## Ambiente verificado
Windows 10 Pro 19045 · i7-2600 (sem AVX2) · 16 GB RAM · Node 26.13 · npm 11.20 · git 2.56 · FFmpeg/ffprobe 9.0.2 (winget) · Python 3.12/3.15.
Stack: Electron 45.5 (Node 24.22, SQLite 3.54 com FTS5 via `node:sqlite`), React 19, Vite 8, electron-vite 6, zod 4, Vitest 4, electron-builder 26.

## Decisões
- `node:sqlite` embutido em vez de better-sqlite3: zero compilação nativa no Windows, FTS5 e backup disponíveis.
- Sem servidor local: IPC com lista de métodos permitidos, validação de origem do remetente e zod.
- Offline total na F1: CSP `connect-src 'none'` + `webRequest` cancelando qualquer URL externa.
- Busca: FTS5 mantida por triggers, sem acento, por prefixo.
- Os 4 projetos e os 7 perfis próprios entram no banco **uma vez**. Se o usuário excluir algum, ele não volta.
- Perfis próprios informados pelo usuário: Mini Architekt (YouTube UCfHqH9sI3ruEyUrGqVWEG4g "MiniArchitekt :)", TikTok @miniarquitetoo), Palitadas (YouTube @palitadaa, TikTok @palitada.ia), Ouro Clips (YouTube @OuroClipss), DouradoVerse (TikTok @douradoverse, Kwai @douradoverse). Para isso, YouTube foi habilitado em Ouro Clips e TikTok em Mini Architekt. Handles `@` ficam marcados "ID a resolver" até a API oficial (F3).
- **IA local da MAIA (F4): modelo pequeno, menos de 1B parâmetros**, quantizado, rodando na CPU, só para textos e análises simples. Pedido explícito do usuário: nada pesado. Manter o modo determinístico como alternativa.

## F1: concluído
Shell (menu recolhível, painel MAIA redimensionável, busca Ctrl+K, atalhos, estados vazios, tokens de cor da direção visual); projetos CRUD com arquivar e excluir com confirmação por nome; perfis por link (YouTube/Instagram/TikTok/Kwai, com validação, normalização e deduplicação) ou manual; episódios (Kanban com arrastar, lista, filtros, checklist, versão, histórico, prazo, horas, custo); arquivos por caminho + SHA-256 com verificação ok/alterado/ausente; configurações (fuso, backup, pasta externa); backup automático (coalescido 90 s após alterações + periódico de 1 h, diário) e restauração com prévia; auditoria. Módulos futuros aparecem no menu marcados F2–F4 com página "não implementado" (sem dados simulados). O painel MAIA informa que o chat é da F4.

## F2: concluído
- **Ideias e bíblia**: banco de ideias com prioridade (impacto × confiança ÷ esforço; é uma ordenação, não previsão), duplicata exata bloqueada, similares avisados (Jaccard), conversão idempotente em episódio. Personagens, notas de continuidade e checagem de repetição.
- **Roteiros e metadados**: roteiro por cenas com versões (só grava versão nova se mudou) e export Markdown; metadados por plataforma com variantes, limites (marcados `verifiedAt: null` até conferir nas fontes oficiais), hashtags normalizadas e seleção da versão final.
- **Prompt Studio e Skills Vault**: prompts versionados com variáveis `{{var}}`, nota, import/export JSON e MD. Skills importadas de pasta ficam **pendentes**; só ativam depois de aprovadas; nova versão (SHA diferente) volta para pendente; reverter versão. Sons indexados por referência.
- **Mídia** (FFmpeg 9.0.2 do PATH; Whisper reaproveitando o Python 3.12 + faster-whisper e os modelos base/small do Cortador Automático, só leitura, offline): probe, quadros, cortes com 9:16 e legenda queimada, transcrição para SRT/VTT, editor SRT com validação, QA (loudness, silêncio, resolução, duração). Fila de tarefas persistente, concorrência 1, cancelamento mata o processo, tarefas interrompidas por queda viram "falhou".
- **Cortador Automático**: importa sessões de `saida/cortes` por referência (mp4/srt/jpg), sem copiar nem alterar.
- **Thumbnail Studio**: canvas local 16:9 (1280×720) e 9:16 (1080×1920), quadros do vídeo ou imagem própria, textos com contorno/sombra/caixa, escurecer, vinheta, marca, variantes A/B, checagem de contraste (WCAG ≥ 3:1) e tamanho no celular, prévia mini, PNG + JPEG, fonte editável `.thumb.json`, nunca sobrescreve.
- **Calendário e pacote**: mês com publicações e prazos, agendamento no fuso das configurações (guardado em UTC, chave de idempotência, perfil precisa ser próprio, da plataforma e do mesmo projeto), pacote de publicação manual (manifesto.json, metadados.txt, cópias de thumbnail/SRT, vídeo referenciado por SHA-256), status publicada/cancelada.
- Correção importante: `.partial()` do zod 4 aplicava defaults e apagava campos em edições parciais. Corrigido com `parsePartial` + teste de regressão.

## Testes realmente executados (F2, 27/11/2026)
- `npx tsc --noEmit`: ok.
- `npx vitest run`: **38/38** (~25 s). Inclui MP4 sintético real (ffmpeg), probe, quadros PNG, corte 9:16, QA, **cancelamento** (processo morto, saída parcial removida), **Whisper real** em fala pt-BR gerada pelo SAPI → SRT válido → corte com legenda queimada, import do Cortador, pacote de publicação, thumbnail PNG, **originais intactos** (SHA igual antes/depois).
- `npm run smoke`: ok. Capturas 1366×768 de todas as 11 páginas, **sem erros no console**.
- `npm run dist` + smoke do app empacotado: ok; `resources/workers/transcribe.py` incluído.

## Limitações conhecidas (F2)
- Transcrição depende do runtime do Cortador Automático (Python + faster-whisper). Sem ele, a aba mostra o diagnóstico e não transcreve.
- Limites de metadados por plataforma não foram conferidos nas fontes oficiais (ficam marcados como não verificados).
- Thumbnail Studio não tem arrastar com o mouse (posição por controles) nem remoção de fundo.
- Fluxos das páginas novas testados por serviços e capturas; cliques de ponta a ponta na UI (ex.: transcrever pelo botão) não foram automatizados.
- Bundle do renderer ~1 MB; otimizar na F6.

## Testes realmente executados (F1, 27/11/2026)
- `npx tsc --noEmit`: ok.
- `npx vitest run`: **17/17**. Cobrem URLs válidas e inválidas, primeira execução, reinício, CRUD, validações, hash, arquivos alterados ou ausentes, busca, backup, restauração ida e volta, backup corrompido recusado, path traversal, rotação e temporário órfão (queda de energia).
- `npm run smoke` (Electron real, grava → reinicia → verifica): ok. Inclui o renderer carregando o dashboard, IPC, renderer sem Node, CSP e sessão bloqueando rede, persistência, restauração e busca.
- **App empacotado** `dist/win-unpacked/Dourado Studio.exe` com o mesmo smoke: ok.
- Capturas em 1366×768 e 1920×1080 revisadas. O layout de Canais foi ajustado para telas pequenas.
- `npm run dist`: gerou `DouradoStudio-Setup-0.1.0.exe` (117 MB) e `DouradoStudio-Portable-0.1.0.exe` (106 MB), sem assinatura de código.

## Limitações conhecidas
- Sem ícone próprio (usa o ícone padrão do Electron) e sem assinatura digital: o Windows SmartScreen pode alertar.
- O instalador NSIS não foi executado de ponta a ponta (instalar/desinstalar); só o app desempacotado foi testado.
- Inscritos, views e monetização aparecem como "indisponível" até a F3.
- O bundle do renderer tem 845 KB (zod incluso); otimizar na F6.

## Próximo passo (F3)
1. API oficial do YouTube (chave do usuário, quotas, cache) para resolver handles @ e ler estatísticas reais.
2. Radar de concorrentes com snapshots e amostra declarada.
3. Monetização: regras oficiais datadas + entrada manual.
4. Rede liberada só para os domínios oficiais necessários, com autorização explícita.
