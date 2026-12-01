# Inventário de software e recursos locais (F2, 27/11/2026)

Inspeção superficial, somente leitura. Nada foi executado, copiado ou modificado nas pastas de origem.

## Cortador Automático
- Programa: `%LOCALAPPDATA%\Programs\CortadorAutomatico\CortadorAutomatico.exe`. Versão 2.0.4, "© 2026 Gabriel Workspace". Instalado por Inno Setup (`unins000.exe`).
- Estrutura: interface web local (`app/src/server.js`, Node embarcado) + Python 3.12.10 embarcado (`runtime/python`) com **faster-whisper 1.2.1** e **ctranslate2 4.8.2** (funcionam neste i7-2600 sem AVX2, testado com import).
- Modelos já presentes: `faster-whisper-base` e `faster-whisper-small` (Systran, licença MIT).
- **Não há CLI nem API documentada.** Não foi feita engenharia reversa do `server.js`.
- Pasta de trabalho: `D:\CortadorAutomatico\` (`trabalho\` com WAV/JSON temporários, `saida\cortes\<sessão>\clipe-NN-notaNN-TITULO.{mp4,srt,jpg}`).
- **Integração escolhida:** (1) botão para abrir o programa; (2) importar a pasta de saída: cada clipe vira referência (caminho + SHA-256) com nota, título e SRT, sem copiar o MP4; (3) o worker de transcrição do Dourado Studio **reutiliza em modo leitura** o Python e os modelos do Cortador, com script próprio, sem baixar nada. Se o Cortador for desinstalado, o diagnóstico mostra "indisponível" e pede outro caminho.

## Blender
- `C:\Program Files\Blender Foundation\Blender 4.2` e `Blender 5.2`. Detectados pelo diagnóstico. Render headless fica para depois (F2/F6, com scripts próprios e autorização).
- ArtCraft (`%LOCALAPPDATA%\Programs\ArtCraft`): somente registro; sem integração (não é dependência).

## Biblioteca de skills: `C:\MEUS_ARQUIVOS\Downloads_antigos_C\PALITADAS\SKILLS`
| Pasta | Arquivos | MB | SKILL.md | Scripts | Licença | Decisão inicial |
|---|---|---|---|---|---|---|
| humanizer-main | 15 | 0,1 | 1 | 0 | MIT | **Prioritária** (escrita natural). Já existe a versão `humanizer` instalada no Claude Code |
| marketingskills-main | 900 | 7,4 | 53 | 4 | MIT | **Prioritária** (SEO/copy): importar seletivamente via Vault |
| skills-main | 265 | 0,9 | 13 | 0 | não encontrada | Indexar; ativar só após conferir licença |
| agents-main | 1166 | 7,9 | 185 | 10 | MIT | Indexar; muitas duplicam; aprovar caso a caso |
| SkillSpector-main | 598 | 12,7 | 34 | 1 | Apache-2.0 | Indexar; candidato a auditoria estática de skills (não executar) |
| hyperframes-main | 10633 | 313 | 29 | 32 | Apache-2.0 | Já instalado como skill do Claude Code; não duplicar |
| lemo-opuscar-main | 3944 | 136 | 2 | 198 | própria (Lemomo) | Já instalado; licença própria: não redistribuir |
| reanimate-main | 378 | 36 | 1 | 1 | MIT | Já instalado no Claude Code |
| frontend-slides-main | 163 | 3,4 | 2 | 4 | MIT | Baixa prioridade |
| ponytail-main | 216 | 11,7 | 12 | 2 | MIT | Indexar; avaliar depois |
| claude-mem-main | 3975 | 71,5 | 47 | 24 | Apache-2.0 | Referência para memória da MAIA (F4); não instalar (tem hooks/scripts) |
| Agent-Reach-main | 124 | 1,1 | 1 | 2 | MIT | Pesquisa web: só na F3/F4 e com opt-in; risco de scraping, revisar termos |
| freellmapi-main | 1441 | 20,7 | 0 | 7 | MIT | **Não usar**: proxy de LLM "grátis" pode violar termos e expor dados (regra do prompt mestre) |
| ResetExplode-main | 121 | 4,9 | 0 | 1 | MIT | Sem SKILL.md; ignorar até haver uso |
| 230 / 336 / 450 SFX | 937 áudios | ~645 | — | — | **não declarada** | Indexar por referência; marcar "licença a confirmar" |
| drive-download-…zip | 1 | 469 | — | — | — | **Não extraído** (exige autorização e necessidade) |

**Regras aplicadas no Skills Vault:** o importador só lê `SKILL.md` (frontmatter + texto) e o `LICENSE` mais próximo. Registra caminho, SHA-256, repositório de origem e licença. Tudo entra **pendente**; nada é ativado, executado nem copiado para `.claude/skills` sem aprovação explícita. O texto importado é tratado como dado, não como instrução.
