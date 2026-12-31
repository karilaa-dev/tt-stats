import { safeExternalUrl } from "@/lib/security/links"

const xHosts = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
  "m.twitter.com",
])

const pinterestHost =
  /^(?:(?:www|m|[a-z]{2})\.)?pinterest\.(?:com|fr|de|ch|jp|cl|ca|it|co\.uk|nz|ru|com\.au|at|pt|co\.kr|es|com\.mx|dk|ph|th|com\.uy|co|nl|info|kr|ie|vn|com\.vn|ec|mx|in|pe|co\.at|hu|co\.in|co\.nz|id|com\.ec|com\.py|tw|be|uk|com\.bo|com\.pe|com\.br)$/u

function pinterestPostUrl(id: string): string | null {
  return /^[1-9]\d{0,19}$/u.test(id)
    ? `https://www.pinterest.com/pin/${id}/`
    : null
}

function xPostUrl(id: string, creator?: string | null): string | null {
  if (!/^[1-9]\d{0,19}$/u.test(id) || BigInt(id) > 18446744073709551615n)
    return null
  const name = creator?.trim().replace(/^@/u, "") ?? ""
  const handle = /^\w{1,15}$/u.test(name) ? name : "i"
  return `https://x.com/${handle}/status/${id}`
}

/** Recognize full post URLs, not short/share redirects on the same host. */
export function fullPostUrl(value?: string | null): string | null {
  const safe = safeExternalUrl(value)
  if (!safe) return null
  const url = new URL(safe)
  if (url.port) return null
  if (pinterestHost.test(url.hostname)) {
    const match = /^\/pin\/(?:[^/]*--)?(\d+)(?:\/sent)?\/?$/u.exec(url.pathname)
    return match ? pinterestPostUrl(match[1]) : null
  }
  if (xHosts.has(url.hostname)) {
    const match =
      /^\/(\w{1,15}|i\/web)\/status(?:es)?\/(\d+)(?:\/(?:photo|video)\/[1-9]\d?)?\/?$/u.exec(
        url.pathname
      )
    return match ? xPostUrl(match[2], match[1]) : null
  }
  const host = url.hostname.replace(/^www\./u, "").toLowerCase()
  const post =
    host === "tiktok.com"
      ? /^\/@[^/]*\/(?:video|photo)\/\d+\/?$/u.test(url.pathname)
      : host === "instagram.com" &&
        /^\/(?:p|reel|tv)\/[\w-]+\/?$/u.test(url.pathname)
  if (!post) return null
  url.protocol = "https:"
  url.search = ""
  url.hash = ""
  return url.href
}

export function canonicalPostUrl(input: {
  platform: string | null
  videoId: string | null
  creator: string | null
  canonicalLink: string | null
  mediaKind: string
}): string | null {
  const id = input.videoId?.trim()
  if (!id) return null
  const stored = fullPostUrl(input.canonicalLink)
  if (stored) {
    const url = new URL(stored)
    const host = url.hostname.replace(/^www\./u, "")
    if (
      host === `${input.platform}.com` &&
      url.pathname.split("/").filter(Boolean).at(-1) === id
    )
      return stored
  }
  if (input.platform === "tiktok" && /^\d+$/u.test(id)) {
    const creator = input.creator?.trim().replace(/^@/u, "") ?? ""
    const handle = /^[\w.]*$/u.test(creator) ? creator : ""
    return `https://www.tiktok.com/@${handle}/${input.mediaKind === "images" ? "photo" : "video"}/${id}`
  }
  if (input.platform === "pinterest") return pinterestPostUrl(id)
  if (input.platform === "x") return xPostUrl(id, input.creator)
  // Instagram's platform ID is a shortcode. Do not manufacture a URL from a
  // numeric media database ID, which is not an Instagram shortcode.
  if (
    input.platform === "instagram" &&
    /^[\w-]+$/u.test(id) &&
    !/^\d+$/u.test(id)
  )
    return `https://www.instagram.com/p/${id}/`
  return null
}

/** Only recognizable short/mobile sharing links supplement a canonical post. */
export function isSharingUrl(value?: string | null): boolean {
  const safe = safeExternalUrl(value)
  if (!safe) return false
  const url = new URL(safe)
  if (url.hostname === "pin.it")
    return !url.port && /^\/[A-Za-z0-9_-]{1,64}\/?$/u.test(url.pathname)
  if (
    [
      "vm.tiktok.com",
      "vt.tiktok.com",
      "m.tiktok.com",
      "m.instagram.com",
    ].includes(url.hostname)
  )
    return true
  const host = url.hostname.replace(/^www\./u, "")
  return (
    (host === "tiktok.com" && /^\/t\/[^/]+\/?$/u.test(url.pathname)) ||
    (host === "instagram.com" && /^\/share\/[^/]+/u.test(url.pathname))
  )
}
