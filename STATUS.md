# STATUS

**Fase atual:** F1 Fundação: **concluída e testada** (27/11/2026). Próxima: **F2 Produção local**.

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

## Testes realmente executados (27/11/2026)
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

## Próximo passo (F2)
1. Inspecionar, com autorização, a pasta "Criacão Ifen Vídeo e 3D" (Cortador Automático, Blender) e a biblioteca `C:\MEUS_ARQUIVOS\Downloads_antigos_C\PALITADAS\SKILLS`. Só inventário, sem executar nada.
2. Ideias, personagens e continuidade; roteiros e metadados; Prompt Studio e Skills Vault.
3. Mídia: worker FFmpeg (frames, cortes), Whisper sem AVX2 (whisper.cpp com build compatível; baixar o modelo só com autorização), editor SRT.
4. Thumbnail Studio (composição local) e pasta de publicação + calendário.
