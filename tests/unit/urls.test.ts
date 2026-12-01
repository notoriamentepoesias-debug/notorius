import { describe, it, expect } from 'vitest'
import { parsePlatformUrl } from '../../src/shared/urls'

const ok = (u: string) => { const r = parsePlatformUrl(u); if (!r.ok) throw new Error(r.error); return r.value }

describe('parsePlatformUrl', () => {
  it('YouTube: handle, channel id, vídeo, shorts, youtu.be, playlist', () => {
    expect(ok('https://www.youtube.com/@palitadaa')).toMatchObject({ platform: 'youtube', kind: 'channel', externalId: '@palitadaa', needsResolution: true })
    expect(ok('youtube.com/@OuroClipss')).toMatchObject({ externalId: '@ouroclipss', normalizedUrl: 'https://www.youtube.com/@ouroclipss' })
    expect(ok('https://www.youtube.com/channel/UCfHqH9sI3ruEyUrGqVWEG4g')).toMatchObject({ idType: 'channel_id', externalId: 'UCfHqH9sI3ruEyUrGqVWEG4g', needsResolution: false })
    expect(ok('https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toMatchObject({ kind: 'video', externalId: 'dQw4w9WgXcQ' })
    expect(ok('https://youtu.be/dQw4w9WgXcQ?si=abc')).toMatchObject({ kind: 'video', externalId: 'dQw4w9WgXcQ' })
    expect(ok('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toMatchObject({ kind: 'video' })
    expect(ok('https://www.youtube.com/playlist?list=PL1234567890abc')).toMatchObject({ kind: 'playlist' })
  })
  it('TikTok, Instagram, Kwai', () => {
    expect(ok('https://www.tiktok.com/@palitada.ia')).toMatchObject({ platform: 'tiktok', kind: 'channel', externalId: '@palitada.ia' })
    expect(ok('https://www.tiktok.com/@douradoverse/video/7300000000000000000')).toMatchObject({ kind: 'video' })
    expect(ok('https://vm.tiktok.com/ZMabc123/')).toMatchObject({ kind: 'shortlink', needsResolution: true })
    expect(ok('https://www.kwai.com/@douradoverse')).toMatchObject({ platform: 'kwai', externalId: '@douradoverse' })
    expect(ok('https://www.instagram.com/Some.User/')).toMatchObject({ platform: 'instagram', externalId: 'some.user' })
    expect(ok('https://www.instagram.com/reel/Cabc123xyz/')).toMatchObject({ kind: 'video' })
  })
  it('rejeita domínios, esquemas e formatos inválidos', () => {
    for (const u of ['', 'https://evil.example.com/@x', 'javascript:alert(1)', 'ftp://youtube.com/@abc', 'https://user:pw@youtube.com/@abc',
      'https://youtube.com/', 'https://www.instagram.com/explore/', 'https://youtube.com.evil.com/@abc', 'https://www.tiktok.com/foo'])
      expect(parsePlatformUrl(u).ok, u).toBe(false)
  })
})
