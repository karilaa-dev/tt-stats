import type { APIRoute } from "astro"
import { beginTelegramLogin } from "@/lib/auth/telegram"
import { WRAPPED_PATH, WRAPPED_YEAR } from "@/lib/stats/types"
import {
  LOGIN_COOKIE,
  LOGIN_SECONDS,
  loginTransactions,
  randomToken,
  sessionCookieOptions,
} from "@/lib/auth/session"
// Automatic browser login may start on a filtered dashboard or shared recap.
function statsDestination(value: string | null) {
  if (!value || value.length > 2048 || !value.startsWith("/")) return
  const path = value.split("?")[0]
  if (
    path !== WRAPPED_PATH &&
    path !== "/admin" &&
    !/^\/dashboard(?:\/[a-z]+)?\/?$/u.test(path)
  )
    return
  const target = new URL(value, "https://stats.invalid")
  return target.pathname + target.search
}

export const GET: APIRoute = async ({ cookies, url, redirect, request }) => {
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return new Response(null, { status: 403 })
  const wrapped = url.searchParams.get("wrapped") === String(WRAPPED_YEAR)
  const automatic =
    !wrapped && statsDestination(url.searchParams.get("returnTo"))
  try {
    const previous = cookies.get(LOGIN_COOKIE)?.value
    if (previous) await loginTransactions.delete(previous)
    const { url: loginUrl, transaction } = await beginTelegramLogin()
    if (wrapped) transaction.returnToWrapped = true
    if (automatic) {
      // Ask for a non-interactive OIDC check. Explicit sign-in stays interactive.
      loginUrl.searchParams.set("prompt", "none")
      transaction.returnTo = automatic
    }
    const token = randomToken()
    await loginTransactions.set(token, transaction, LOGIN_SECONDS * 1000)
    cookies.set(
      LOGIN_COOKIE,
      token,
      sessionCookieOptions(url.protocol === "https:", LOGIN_SECONDS)
    )
    return redirect(loginUrl.href, 303)
  } catch {
    if (automatic) return redirect(automatic, 303)
    return redirect(
      `${wrapped ? WRAPPED_PATH : "/dashboard/me"}?login=unavailable`,
      303
    )
  }
}
