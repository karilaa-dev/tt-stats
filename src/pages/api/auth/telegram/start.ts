import type { APIRoute } from "astro"
import { beginTelegramLogin, getOAuthEnv } from "@/lib/auth/telegram"
import { WRAPPED_PATH, WRAPPED_YEAR } from "@/lib/stats/types"
import { setLoginTransaction, randomToken } from "@/lib/auth/session"
export const GET: APIRoute = async ({ cookies, url, redirect, request }) => {
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return new Response(null, { status: 403 })
  const wrapped = url.searchParams.get("wrapped") === String(WRAPPED_YEAR)
  try {
    const { url: loginUrl, transaction } = await beginTelegramLogin()
    if (wrapped) transaction.returnToWrapped = true
    await setLoginTransaction(cookies, url, transaction)
    return redirect(loginUrl.href, 303)
  } catch {
    return redirect(
      `${wrapped ? WRAPPED_PATH : "/dashboard/me"}?login=unavailable`,
      303
    )
  }
}

export const POST: APIRoute = async ({ cookies, url, request }) => {
  const env = getOAuthEnv()
  if (!env) return new Response(null, { status: 503 })
  if (request.headers.get("origin") !== url.origin || url.origin !== env.origin)
    return new Response(null, { status: 403 })
  const nonce = randomToken()
  await setLoginTransaction(cookies, url, { inApp: true, nonce })
  return Response.json(
    { clientId: env.id, nonce },
    {
      headers: { "Cache-Control": "no-store" },
    }
  )
}
