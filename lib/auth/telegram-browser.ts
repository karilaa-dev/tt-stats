import type { BrowserSession } from "./types"

const attempted = "tt-stats:telegram-inapp"
const inApp = "https://oauth.telegram.org/inapp"
type Bridge = { postEvent: (event: string, data: string) => void }
type Receiver = {
  receiveEvent?: (event: string, data?: { result_url?: string } | null) => void
}
type TelegramWindow = Window & {
  TelegramWebviewProxy?: Bridge
  Telegram?: { WebView?: Receiver; TelegramGameProxy?: Receiver }
}

export function suppressTelegramLogin() {
  try {
    sessionStorage.setItem(attempted, "1")
  } catch {
    // Automatic login is disabled when storage is unavailable.
  }
}

// Telegram Android calls WebView, iOS calls TelegramGameProxy. Both may
// acknowledge support again when the actual authorization request is sent.
function request(bridge: Bridge, url?: string) {
  const telegram = ((window as TelegramWindow).Telegram ??= {})
  const android = (telegram.WebView ??= {})
  const ios = (telegram.TelegramGameProxy ??= {})
  const previousAndroid = android.receiveEvent
  const previousIOS = ios.receiveEvent
  return new Promise<string | null>((resolve, reject) => {
    const timer = setTimeout(
      () => {
        cleanup()
        if (url) reject(new Error("Telegram did not respond"))
        else resolve(null)
      },
      url ? 120_000 : 1500
    )
    function cleanup() {
      clearTimeout(timer)
      android.receiveEvent = previousAndroid
      ios.receiveEvent = previousIOS
    }
    const receive: Receiver["receiveEvent"] = (event, data) => {
      if (!url && event === "oauth_supported") {
        cleanup()
        resolve("supported")
      } else if (url && event === "oauth_result_failed") {
        cleanup()
        resolve(null)
      } else if (url && event === "oauth_result_confirmed") {
        cleanup()
        // Never navigate to an event URL. Only the one-time code is used.
        try {
          const code = new URL(data?.result_url ?? "").searchParams.get("token")
          if (!code) throw new Error("Missing Telegram login result")
          resolve(code)
        } catch (error) {
          reject(error)
        }
      }
    }
    android.receiveEvent = (event, data) => {
      receive(event, data)
      previousAndroid?.call(android, event, data)
    }
    ios.receiveEvent = (event, data) => {
      receive(event, data)
      previousIOS?.call(ios, event, data)
    }
    try {
      bridge.postEvent("oauth_request", JSON.stringify({ url }))
    } catch (error) {
      cleanup()
      reject(error)
    }
  })
}

async function telegramRequest(params: Record<string, string>) {
  const response = await fetch(`${inApp}?${new URLSearchParams(params)}`, {
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error("Telegram login unavailable")
  return response.json()
}

async function signIn(bridge: Bridge) {
  if (!(await request(bridge))) return "unsupported"
  const start = await fetch("/api/auth/telegram/start", { method: "POST" })
  if (!start.ok) throw new Error("Telegram login unavailable")
  const { clientId, nonce } = await start.json()
  // Same in-app exchange as Telegram's login SDK. Both requests originate
  // from Stats so Telegram can check the bot's Trusted Origins.
  const { url } = await telegramRequest({
    scope: "openid profile",
    origin: location.origin,
    client_id: clientId,
    response_type: "id_token",
    nonce,
  })
  const link = new URL(url)
  const oauthLink =
    (link.protocol === "tg:" &&
      ((link.host === "resolve" &&
        link.searchParams.get("domain") === "oauth" &&
        link.searchParams.get("startapp")) ||
        (link.host === "oauth" && link.searchParams.get("token")))) ||
    (link.origin === "https://t.me" &&
      link.pathname === "/oauth" &&
      link.searchParams.get("startapp"))
  if (!oauthLink) throw new Error("Invalid Telegram login link")
  const code = await request(bridge, url)
  if (!code) return "cancelled"
  const { result } = await telegramRequest({ code })
  if (typeof result !== "string" || !result)
    throw new Error("Telegram login failed")
  const response = await fetch("/api/auth/telegram/callback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken: result }),
  })
  if (response.status !== 204) throw new Error("Telegram login failed")
  const target = new URL(location.href)
  target.searchParams.delete("login")
  location.replace(target.href)
  return "verified"
}

let pending: ReturnType<typeof signIn> | undefined
export function loginInTelegram() {
  const bridge = (window as TelegramWindow).TelegramWebviewProxy
  if (typeof bridge?.postEvent !== "function") return
  if (!pending) {
    suppressTelegramLogin()
    pending = signIn(bridge).finally(() => {
      pending = undefined
    })
  }
  return pending
}

export async function autoLoginWithTelegram(session: BrowserSession) {
  if (
    session.user ||
    !session.loginAvailable ||
    new URLSearchParams(location.search).has("login")
  )
    return
  try {
    if (sessionStorage.getItem(attempted)) return
    await loginInTelegram()
  } catch {
    // Keep the current page usable. Explicit sign-in can retry.
  }
}
