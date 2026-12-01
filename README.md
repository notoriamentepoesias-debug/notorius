# Dourado Studio + MAIA

App desktop Windows, local-first, para a produtora (Palitadas, DouradoVerse, Mini Architekt, Ouro Clips).
Versão atual: **0.1.0, Fases 1 (Fundação) e 2 (Produção local)**. Veja `STATUS.md` para o que está pronto e o que falta.

## Usar
- **Instalador:** `dist\DouradoStudio-Setup-0.1.0.exe` (instala só para o seu usuário).
- **Portátil:** `dist\DouradoStudio-Portable-0.1.0.exe` (roda sem instalar).
- Os dados ficam em `%APPDATA%\DouradoStudio\` (`data\dourado.db` e `backups\`), fora da pasta do programa.
- Atalhos: `Ctrl+K` busca global · `Ctrl+B` recolher menu · `Ctrl+M` painel MAIA · `Ctrl+1…9` páginas.
- Mídia usa o FFmpeg do PATH e, para legendas, o Python + faster-whisper do Cortador Automático (tudo offline; ajuste as pastas em Configurações).

## Desenvolver
Requisitos: Node.js 22.13 ou superior (testado com 26.13) e Windows 10. Nenhuma ferramenta de compilação C++ é necessária: o banco usa o `node:sqlite` nativo do Electron.

```powershell
npm install
npm run dev        # app com recarga automática
npm test           # testes unitários e de integração (Vitest)
npm run typecheck
npm run build; npm run smoke   # abre o Electron real 2×: grava, reinicia e verifica
npm run dist       # gera instalador NSIS + portátil em dist\
```

## Arquitetura (resumo)
- `src/main`: processo principal. Inclui banco SQLite (WAL, migrações versionadas, FTS5), serviços, backup, IPC validado com zod e segurança.
- `src/preload`: ponte mínima `window.ds.invoke(método, …)` com lista de métodos permitidos.
- `src/renderer`: React sem Node (`contextIsolation` e `sandbox`, CSP restritiva).
- `src/shared`: contratos, validação e normalização de URLs.
- Rede: **toda requisição externa é bloqueada** nesta versão (CSP + filtro de sessão). Links de perfil abrem no navegador padrão.
- Arquivos de mídia são **referenciados** por caminho e SHA-256. Nunca são copiados nem alterados.
- Backups: `VACUUM INTO` → `integrity_check` → SHA-256 → rename atômico → manifesto `.json`. Rotação de 24 automáticos, 7 diários, 20 manuais e 10 pré-restauração, com limite de disco. A restauração mostra uma prévia, pede que você digite RESTAURAR e salva o estado atual antes.

## Segurança e privacidade
Nenhuma credencial embutida, nenhuma telemetria, nenhum servidor local. Exclusões e restaurações pedem confirmação. Tudo fica registrado em Auditoria.
