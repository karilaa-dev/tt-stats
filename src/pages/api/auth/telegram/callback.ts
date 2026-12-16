import type { APIRoute } from "astro"
import { finishTelegramLogin, verifyInAppLogin } from "@/lib/auth/telegram"
import { telegramLoginFailureDetails } from "@/lib/auth/diagnostics"
import { WRAPPED_PATH } from "@/lib/stats/types"
import { takeLoginTransaction, setUserSession } from "@/lib/auth/session"
export const GET: APIRoute = async ({ cookies, url, redirect }) => {
  let destination = "/dashboard/me"
  try {
    const transaction = await takeLoginTransaction(cookies)
    if (
      !transaction ||
      "inApp" in transaction ||
      url.searchParams.getAll("state").length !== 1 ||
      url.searchParams.get("state") !== transaction.state
    )
      return redirect("/dashboard/me?login=expired", 303)
    if (transaction.returnToWrapped) destination = WRAPPED_PATH
    if (url.searchParams.has("error"))
      return redirect(`${destination}?login=cancelled`, 303)
    const user = await finishTelegramLogin(url, transaction)
    await setUserSession(cookies, url, user)
    return redirect(destination, 303)
  } catch (error) {
    console.error(
      "[telegram-login] callback failed",
      telegramLoginFailureDetails(error)
    )
    return redirect(`${destination}?login=failed`, 303)
  }
}

export const POST: APIRoute = async ({ cookies, url, request }) => {
  if (request.headers.get("origin") !== url.origin)
    return new Response(null, { status: 403 })
  const body = await request.json().catch(() => null)
  if (
    typeof body?.idToken !== "string" ||
    !body.idToken ||
    body.idToken.length > 12_000
  )
    return new Response(null, { status: 400 })
  const transaction = await takeLoginTransaction(cookies)
  if (!transaction || !("inApp" in transaction))
    return new Response(null, { status: 401 })
  try {
    const user = await verifyInAppLogin(body.idToken, transaction.nonce)
    await setUserSession(cookies, url, user)
    return new Response(null, { status: 204 })
  } catch (error) {
    console.error(
      "[telegram-login] in-app verification failed",
      telegramLoginFailureDetails(error)
    )
    return new Response(null, { status: 401 })
  }
}
