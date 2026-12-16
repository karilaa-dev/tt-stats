import type { BrowserSession } from "./types"

type TelegramWindow = Window & {
  Telegram?: {
    WebApp?: { initData?: string }
    WebView?: { receiveEvent: (event: string, data?: unknown) => void }
  }
  TelegramWebviewProxy?: { postEvent: (event: string, data: string) => void }
  external: { notify?: unknown }
}

const attempted = "tt-stats:telegram-login"

export function suppressTelegramLogin() {
  try {
    sessionStorage.setItem(attempted, "1")
  } catch {
    // Automatic redirects are disabled when storage is unavailable.
  }
}

// The ordinary Telegram browser also exposes postEvent. Check for a Mini App
// response before consuming a fragment that could have come from a shared link.
function isMiniApp(browser: TelegramWindow) {
  if (typeof browser.TelegramWebviewProxy?.postEvent !== "function")
    return false
  const proxy = browser.TelegramWebviewProxy
  const telegram = (browser.Telegram ??= {})
  const previous = telegram.WebView
  return new Promise<boolean>((resolve) => {
    const finish = (confirmed: boolean) => {
      clearTimeout(timer)
      telegram.WebView = previous
      resolve(confirmed)
    }
    const timer = setTimeout(() => finish(false), 1500)
    telegram.WebView = {
      receiveEvent(event, data) {
        previous?.receiveEvent(event, data)
        if (event === "theme_changed") finish(true)
      },
    }
    try {
      proxy.postEvent("web_app_request_theme", "{}")
    } catch {
      finish(false)
    }
  })
}

export async function autoLoginWithTelegram(session: BrowserSession) {
  const browser = window as TelegramWindow
  const { location, history } = browser
  const bridge = typeof browser.TelegramWebviewProxy?.postEvent === "function"
  const fragment = new URLSearchParams(location.hash.slice(1))
  const launch = fragment.get("tgWebAppData")
  if (launch)
    history.replaceState(history.state, "", location.pathname + location.search)
  let initData = browser.Telegram?.WebApp?.initData
  if (!initData && launch) {
    const desktop = typeof browser.external?.notify === "function"
    if (desktop || (await isMiniApp(browser))) initData = launch
  }
  if (initData) {
    suppressTelegramLogin()
    const response = await fetch("/api/auth/telegram/mini-app", {
      method: "POST",
      body: initData,
      redirect: "error",
      cache: "no-store",
    })
    return response.ok
  }

  // Browser hints can start OAuth, but cannot establish an identity.
  if (
    session.user ||
    !session.loginAvailable ||
    new URLSearchParams(location.search).has("login") ||
    (!bridge &&
      !/\bTelegram(?:-Android|-iOS)?(?:\/|\s|$)/iu.test(navigator.userAgent))
  )
    return false
  try {
    if (sessionStorage.getItem(attempted)) return false
    sessionStorage.setItem(attempted, "1")
  } catch {
    return false
  }
  const params = new URLSearchParams({
    returnTo: location.pathname + location.search,
  })
  location.replace(`/api/auth/telegram/start?${params}`)
  return false
}
