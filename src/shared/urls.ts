// Validação e normalização de URLs de perfis/vídeos. Puro, sem rede.
export type Platform = 'youtube' | 'instagram' | 'tiktok' | 'kwai'
export type UrlKind = 'channel' | 'video' | 'playlist' | 'shortlink'
export interface ParsedUrl {
  platform: Platform
  kind: UrlKind
  idType: 'handle' | 'channel_id' | 'custom' | 'user' | 'video' | 'playlist' | 'username' | 'post' | 'shortlink'
  externalId: string
  normalizedUrl: string
  needsResolution: boolean // true quando só uma API/visita oficial pode resolver o ID definitivo
}
export type ParseResult = { ok: true; value: ParsedUrl } | { ok: false; error: string }

const HOSTS: Record<string, Platform> = {
  'youtube.com': 'youtube', 'www.youtube.com': 'youtube', 'm.youtube.com': 'youtube', 'youtu.be': 'youtube',
  'instagram.com': 'instagram', 'www.instagram.com': 'instagram',
  'tiktok.com': 'tiktok', 'www.tiktok.com': 'tiktok', 'm.tiktok.com': 'tiktok', 'vm.tiktok.com': 'tiktok', 'vt.tiktok.com': 'tiktok',
  'kwai.com': 'kwai', 'www.kwai.com': 'kwai', 'k.kwai.com': 'kwai', 'kwai.net': 'kwai', 'www.kwai.net': 'kwai'
}
const IG_RESERVED = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'direct', 'tv'])
const fail = (error: string): ParseResult => ({ ok: false, error })
const ok = (v: ParsedUrl): ParseResult => ({ ok: true, value: v })

export function parsePlatformUrl(input: string): ParseResult {
  const raw = (input ?? '').trim()
  if (!raw) return fail('URL vazia.')
  if (raw.length > 2048) return fail('URL longa demais.')
  let u: URL
  try { u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`) } catch { return fail('URL inválida.') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return fail('Use um link http(s).')
  if (u.username || u.password) return fail('URL com credenciais não é aceita.')
  const host = u.hostname.toLowerCase()
  const platform = HOSTS[host]
  if (!platform) return fail(`Domínio não suportado: ${host}. Aceitos: YouTube, Instagram, TikTok, Kwai.`)
  const seg = u.pathname.split('/').filter(Boolean).map(decodeURIComponent)

  if (platform === 'youtube') {
    if (host === 'youtu.be') {
      return seg[0] && /^[\w-]{11}$/.test(seg[0])
        ? ok({ platform, kind: 'video', idType: 'video', externalId: seg[0], normalizedUrl: `https://www.youtube.com/watch?v=${seg[0]}`, needsResolution: false })
        : fail('Link youtu.be sem ID de vídeo válido.')
    }
    const v = u.searchParams.get('v')
    if (seg[0] === 'watch' && v && /^[\w-]{11}$/.test(v))
      return ok({ platform, kind: 'video', idType: 'video', externalId: v, normalizedUrl: `https://www.youtube.com/watch?v=${v}`, needsResolution: false })
    if ((seg[0] === 'shorts' || seg[0] === 'live') && seg[1] && /^[\w-]{11}$/.test(seg[1]))
      return ok({ platform, kind: 'video', idType: 'video', externalId: seg[1], normalizedUrl: `https://www.youtube.com/watch?v=${seg[1]}`, needsResolution: false })
    const list = u.searchParams.get('list')
    if (seg[0] === 'playlist' && list && /^[\w-]{10,}$/.test(list))
      return ok({ platform, kind: 'playlist', idType: 'playlist', externalId: list, normalizedUrl: `https://www.youtube.com/playlist?list=${list}`, needsResolution: false })
    if (seg[0]?.startsWith('@') && /^@[\w.\-·]{3,30}$/.test(seg[0])) {
      const h = seg[0].toLowerCase()
      return ok({ platform, kind: 'channel', idType: 'handle', externalId: h, normalizedUrl: `https://www.youtube.com/${h}`, needsResolution: true })
    }
    if (seg[0] === 'channel' && seg[1] && /^UC[\w-]{22}$/.test(seg[1]))
      return ok({ platform, kind: 'channel', idType: 'channel_id', externalId: seg[1], normalizedUrl: `https://www.youtube.com/channel/${seg[1]}`, needsResolution: false })
    if ((seg[0] === 'c' || seg[0] === 'user') && seg[1] && /^[\w.\-]{1,100}$/.test(seg[1]))
      return ok({ platform, kind: 'channel', idType: seg[0] === 'c' ? 'custom' : 'user', externalId: seg[1], normalizedUrl: `https://www.youtube.com/${seg[0]}/${seg[1]}`, needsResolution: true })
    return fail('Link do YouTube não reconhecido (use @handle, /channel/UC…, vídeo, Shorts ou playlist).')
  }

  if (platform === 'instagram') {
    if ((seg[0] === 'p' || seg[0] === 'reel' || seg[0] === 'reels' || seg[0] === 'tv') && seg[1] && /^[\w-]{5,64}$/.test(seg[1]))
      return ok({ platform, kind: 'video', idType: 'post', externalId: seg[1], normalizedUrl: `https://www.instagram.com/${seg[0] === 'p' ? 'p' : 'reel'}/${seg[1]}/`, needsResolution: false })
    if (seg[0] && !IG_RESERVED.has(seg[0].toLowerCase()) && /^[A-Za-z0-9._]{1,30}$/.test(seg[0])) {
      const n = seg[0].toLowerCase()
      return ok({ platform, kind: 'channel', idType: 'username', externalId: n, normalizedUrl: `https://www.instagram.com/${n}/`, needsResolution: false })
    }
    return fail('Link do Instagram não reconhecido (perfil, /p/ ou /reel/).')
  }

  if (platform === 'tiktok') {
    if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
      return seg[0] && /^[\w]{5,20}$/.test(seg[0])
        ? ok({ platform, kind: 'shortlink', idType: 'shortlink', externalId: seg[0], normalizedUrl: `https://${host}/${seg[0]}/`, needsResolution: true })
        : fail('Link curto do TikTok inválido.')
    }
    if (seg[0]?.startsWith('@') && /^@[\w.]{2,24}$/.test(seg[0])) {
      const h = seg[0].toLowerCase()
      if (seg[1] === 'video' && seg[2] && /^\d{8,25}$/.test(seg[2]))
        return ok({ platform, kind: 'video', idType: 'video', externalId: seg[2], normalizedUrl: `https://www.tiktok.com/${h}/video/${seg[2]}`, needsResolution: false })
      return ok({ platform, kind: 'channel', idType: 'username', externalId: h, normalizedUrl: `https://www.tiktok.com/${h}`, needsResolution: false })
    }
    return fail('Link do TikTok não reconhecido (@usuario ou vídeo).')
  }

  // kwai
  if (host === 'k.kwai.com') {
    return seg.length
      ? ok({ platform, kind: 'shortlink', idType: 'shortlink', externalId: seg.join('/'), normalizedUrl: `https://k.kwai.com/${seg.join('/')}`, needsResolution: true })
      : fail('Link curto do Kwai inválido.')
  }
  if (seg[0]?.startsWith('@') && /^@[\w.\-]{2,40}$/.test(seg[0])) {
    const h = seg[0].toLowerCase()
    if (seg[1] === 'video' && seg[2] && /^\d{5,25}$/.test(seg[2]))
      return ok({ platform, kind: 'video', idType: 'video', externalId: seg[2], normalizedUrl: `https://www.kwai.com/${h}/video/${seg[2]}`, needsResolution: false })
    return ok({ platform, kind: 'channel', idType: 'username', externalId: h, normalizedUrl: `https://www.kwai.com/${h}`, needsResolution: false })
  }
  return fail('Link do Kwai não reconhecido (@usuario ou vídeo). Use cadastro manual se necessário.')
}
