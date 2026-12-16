import type { BrowserSession } from "./types"

const attempted = "tt-stats:telegram-login"

export function suppressTelegramLogin() {
  try {
    sessionStorage.setItem(attempted, "1")
  } catch {
    // Automatic redirects are disabled when storage is unavailable.
  }
}

export function autoLoginWithTelegram(session: BrowserSession) {
  const browser = window as Window & {
    TelegramWebviewProxy?: { postEvent?: unknown }
  }
  const bridge = typeof browser.TelegramWebviewProxy?.postEvent === "function"
  // Browser hints can start OAuth, but cannot establish an identity.
  if (
    session.user ||
    !session.loginAvailable ||
    new URLSearchParams(location.search).has("login") ||
    (!bridge &&
      !/\bTelegram(?:-Android|-iOS)?(?:\/|\s|$)/iu.test(navigator.userAgent))
  )
    return
  try {
    if (sessionStorage.getItem(attempted)) return
    sessionStorage.setItem(attempted, "1")
  } catch {
    return
  }
  const params = new URLSearchParams({
    returnTo: location.pathname + location.search,
  })
  location.replace(`/api/auth/telegram/start?${params}`)
}
