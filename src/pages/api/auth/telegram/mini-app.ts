import type { APIRoute } from "astro"
import { verifyMiniAppLogin } from "@/lib/auth/mini-app"
import { getPrincipal, setUserSession } from "@/lib/auth/session"
import { claimMiniAppLogin } from "@/lib/auth/store"

export const POST: APIRoute = async ({ cookies, request, url }) => {
  if (request.headers.get("origin") !== url.origin)
    return new Response(null, { status: 403 })
  const token = process.env.BOT_TOKEN?.trim()
  if (!token || !/^\d+:[\w-]+$/u.test(token))
    return new Response(null, { status: 503 })
  const raw = await request.text()
  if (raw.length > 16_384) return new Response(null, { status: 413 })
  const login = verifyMiniAppLogin(raw, token)
  if (!login) return new Response(null, { status: 401 })
  if (!(await claimMiniAppLogin(login.hash, login.ttl)))
    return new Response(null, { status: 401 })
  const { user } = await getPrincipal(cookies)
  if (user?.id !== login.user.id) await setUserSession(cookies, url, login.user)
  return new Response(null, { status: 204 })
}
