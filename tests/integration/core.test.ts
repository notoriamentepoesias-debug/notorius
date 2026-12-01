import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { AppContext } from '../../src/main/context'
import { OWN_PROFILES } from '../../src/main/seed'

// Fixtures isoladas em pasta temporária; nunca toca os dados reais do usuário.
let dir: string
let ctx: AppContext
beforeEach(async () => { dir = mkdtempSync(path.join(tmpdir(), 'ds-test-')); ctx = new AppContext(dir); await ctx.backups.init() })
afterEach(() => { ctx.close(); rmSync(dir, { recursive: true, force: true }) })
const pal = () => ctx.store.listProjects().find((p) => p.name === 'Palitadas')!

describe('regressão: atualização parcial não apaga campos', () => {
  it('episódio, projeto e ideia mantêm campos não enviados', () => {
    const e = ctx.store.createEpisode({ projectId: pal().id, title: 'Parcial', summary: 'resumo', dueDate: '2026-12-01', hours: 3 })
    ctx.store.updateEpisode({ id: e.id, status: 'producao' })
    expect(ctx.store.getEpisode(e.id)).toMatchObject({ summary: 'resumo', dueDate: '2026-12-01', hours: 3, status: 'producao', version: 1 })
    ctx.store.updateProject({ id: pal().id, goals: 'meta' })
    expect(pal()).toMatchObject({ niche: 'Histórias bíblicas e históricas', goals: 'meta' })
    expect(pal().platforms.length).toBe(3)
  })
})

describe('primeira execução', () => {
  it('cria os 4 projetos e os perfis próprios informados', () => {
    expect(ctx.store.listProjects().map((p) => p.name).sort()).toEqual(['DouradoVerse', 'Mini Architekt', 'Ouro Clips', 'Palitadas'])
    const profiles = ctx.store.listProfiles()
    expect(profiles).toHaveLength(OWN_PROFILES.length)
    expect(profiles.every((p) => p.ownership === 'own')).toBe(true)
    expect(profiles.some((p) => p.platform === 'kwai' && p.externalId === '@douradoverse')).toBe(true)
  })
  it('não ressemeia após o usuário excluir algo', () => {
    const p = ctx.store.listProjects().find((x) => x.name === 'Ouro Clips')!
    ctx.store.deleteProject(p.id, 'Ouro Clips')
    ctx.close(); ctx = new AppContext(dir)
    expect(ctx.store.listProjects().some((x) => x.name === 'Ouro Clips')).toBe(false)
  })
})

describe('CRUD e persistência', () => {
  it('persiste após reiniciar', () => {
    const e = ctx.store.createEpisode({ projectId: pal().id, title: 'Davi e Golias' })
    ctx.store.updateEpisode({ id: e.id, status: 'roteiro', summary: 'nova versão' })
    ctx.close(); ctx = new AppContext(dir)
    const back = ctx.store.getEpisode(e.id)!
    expect(back).toMatchObject({ status: 'roteiro', version: 2 })
    expect(ctx.store.episodeHistory(e.id).map((h) => h.field)).toEqual(expect.arrayContaining(['criado', 'status', 'summary']))
  })
  it('valida perfis: duplicado, domínio e plataforma desabilitada', () => {
    const id = pal().id
    ctx.store.addProfileByUrl({ projectId: id, url: 'https://www.youtube.com/@concorrente_x', ownership: 'competitor' })
    expect(() => ctx.store.addProfileByUrl({ projectId: id, url: 'youtube.com/@CONCORRENTE_X', ownership: 'competitor' })).toThrow(/já está cadastrado/)
    expect(() => ctx.store.addProfileByUrl({ projectId: id, url: 'https://evil.com/@x', ownership: 'own' })).toThrow(/não suportado/)
    expect(() => ctx.store.addProfileByUrl({ projectId: id, url: 'https://www.kwai.com/@x1', ownership: 'own' })).toThrow(/não está habilitada/)
    expect(ctx.store.addProfileManual({ projectId: id, platform: 'instagram', handle: '@palitadas', ownership: 'own' })).toMatchObject({ source: 'manual', needsResolution: true })
  })
  it('exclusão de projeto exige nome exato', () => {
    expect(() => ctx.store.deleteProject(pal().id, 'palitadas')).toThrow(/Confirmação/)
  })
  it('rejeita entradas inválidas', () => {
    expect(() => ctx.store.createProject({ name: '', language: 'pt' })).toThrow()
    expect(() => ctx.store.createProject({ name: 'Palitadas', language: 'pt-BR' })).toThrow(/Já existe/)
    expect(() => ctx.store.createEpisode({ projectId: 'x', title: 'a' })).toThrow()
    expect(() => ctx.store.updateSettings({ timezone: 'Marte/Base' })).toThrow(/Fuso/)
  })
})

describe('arquivos e busca', () => {
  it('vincula por caminho+hash sem alterar o original e detecta mudança/ausência', async () => {
    const f = path.join(dir, 'fixture.txt'); writeFileSync(f, 'conteudo original')
    const e = ctx.store.createEpisode({ projectId: pal().id, title: 'Arquivos' })
    const a = await ctx.store.addAsset({ episodeId: e.id, path: f, role: 'roteiro' })
    expect(a.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(readFileSync(f, 'utf8')).toBe('conteudo original')
    expect((await ctx.store.verifyAssets(e.id))[0].status).toBe('ok')
    writeFileSync(f, 'conteudo alterado!')
    expect((await ctx.store.verifyAssets(e.id))[0].status).toBe('changed')
    rmSync(f)
    expect((await ctx.store.verifyAssets(e.id))[0].status).toBe('missing')
    ctx.store.unlinkAsset(a.id)
  })
  it('busca sem acento e por prefixo', () => {
    ctx.store.createEpisode({ projectId: pal().id, title: 'A Arca de Noé', summary: 'dilúvio' })
    expect(ctx.store.search('noe').some((h) => h.title.includes('Noé'))).toBe(true)
    expect(ctx.store.search('dilu').length).toBeGreaterThan(0)
    expect(ctx.store.search('palitad').some((h) => h.entityType === 'project')).toBe(true)
    expect(ctx.store.search('"; DROP TABLE x --')).toEqual(expect.any(Array))
  })
})

describe('backup e restauração', () => {
  it('cria backup verificado, restaura e guarda o estado anterior', async () => {
    const e = ctx.store.createEpisode({ projectId: pal().id, title: 'Antes do backup' })
    const b = await ctx.backups.create('manual')
    expect(existsSync(path.join(ctx.backups.dir, b.file + '.json'))).toBe(true)
    expect((await ctx.backups.verify(b.file)).ok).toBe(true)
    ctx.store.deleteEpisode(e.id)
    ctx.store.createEpisode({ projectId: pal().id, title: 'Depois do backup' })
    expect((await ctx.backups.preview(b.file)).counts.episodes).toBe(1)
    await expect(ctx.backups.restore(b.file, 'sim')).rejects.toThrow(/RESTAURAR/)
    const r = await ctx.backups.restore(b.file, 'RESTAURAR')
    const titles = ctx.store.listEpisodes().map((x) => x.title)
    expect(titles).toEqual(['Antes do backup'])
    expect((await ctx.backups.list()).some((x) => x.file === r.safetyBackup && x.kind === 'pre-restore')).toBe(true)
    // restaurar o pre-restore traz o estado posterior de volta
    await ctx.backups.restore(r.safetyBackup, 'RESTAURAR')
    expect(ctx.store.listEpisodes().map((x) => x.title)).toEqual(['Depois do backup'])
  })
  it('recusa backup corrompido sem alterar dados', async () => {
    const b = await ctx.backups.create('manual')
    const full = path.join(ctx.backups.dir, b.file)
    const buf = readFileSync(full); buf[buf.length - 100] ^= 0xff; writeFileSync(full, buf)
    expect((await ctx.backups.verify(b.file)).ok).toBe(false)
    await expect(ctx.backups.restore(b.file, 'RESTAURAR')).rejects.toThrow(/inválido/)
    expect(ctx.store.listProjects()).toHaveLength(4)
  })
  it('rejeita nomes de arquivo fora do padrão (path traversal)', async () => {
    await expect(ctx.backups.verify('..\\..\\dourado.db')).rejects.toThrow(/inválido/)
  })
  it('rotação respeita limites', async () => {
    ctx.store.updateSettings({ backupHourlyKeep: 2 })
    for (let i = 0; i < 4; i++) await ctx.backups.create('auto')
    expect((await ctx.backups.list()).filter((b) => b.kind === 'auto')).toHaveLength(2)
  })
  it('sobrevive a temporários órfãos (queda de energia durante backup)', async () => {
    writeFileSync(path.join(ctx.backups.dir, '.tmp-ds-20260101-000000-000-auto.db'), 'lixo parcial')
    await ctx.backups.init()
    expect((await ctx.backups.list())).toHaveLength(0)
  })
  it('auditoria registra operações', () => {
    expect(ctx.store.listAudit().some((a) => a.action === 'create' && a.entityType === 'project')).toBe(true)
  })
})
