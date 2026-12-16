import { expect, test, type Page } from "@playwright/test"

const auth = "tg://resolve?domain=oauth&startapp=telegram-request"
async function telegramBrowser(
  page: Page,
  platform: "WebView" | "TelegramGameProxy",
  cancelFirst = false
) {
  await page.addInitScript(
    ({ platform, cancelFirst, auth }) => {
      Object.assign(window, {
        TelegramWebviewProxy: {
          postEvent(event: string, json: string) {
            if (event !== "oauth_request") throw new Error("Unexpected event")
            const { url } = JSON.parse(json)
            const { receiveEvent } = (
              window as unknown as Window & {
                Telegram: Record<
                  string,
                  { receiveEvent: (event: string, data?: unknown) => void }
                >
              }
            ).Telegram[platform]
            if (!url || platform === "WebView")
              receiveEvent(
                "oauth_supported",
                platform === "WebView" ? { version: 1 } : null
              )
            if (!url) return
            if (url !== auth) throw new Error("Unexpected login URL")
            if (cancelFirst && !sessionStorage.getItem("cancelled")) {
              sessionStorage.setItem("cancelled", "true")
              receiveEvent("oauth_result_failed")
              return
            }
            receiveEvent("oauth_result_confirmed", {
              result_url:
                "https://oauth.telegram.org/inapp?token=one-time-code",
            })
          },
        },
      })
    },
    { platform, cancelFirst, auth }
  )
  const requests = { starts: 0, callbacks: 0, handoffs: 0 }
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: {
        user: requests.callbacks
          ? { id: "42", name: "Lee", username: null }
          : null,
        admin: false,
        loginAvailable: true,
      },
    })
  )
  await page.route("**/api/auth/telegram/start**", (route) => {
    expect(route.request().method()).toBe("POST")
    expect(route.request().headers().origin).toBe(new URL(page.url()).origin)
    requests.starts++
    return route.fulfill({ json: { clientId: "123", nonce: "server-nonce" } })
  })
  await page.route("https://oauth.telegram.org/inapp?*", (route) => {
    const params = new URL(route.request().url()).searchParams
    const origin = new URL(page.url()).origin
    expect(route.request().headers().origin).toBe(origin)
    const headers = { "Access-Control-Allow-Origin": origin }
    if (params.has("code")) {
      expect(params.get("code")).toBe("one-time-code")
      return route.fulfill({ headers, json: { result: "signed-token" } })
    }
    expect(Object.fromEntries(params)).toEqual({
      origin,
      client_id: "123",
      nonce: "server-nonce",
      scope: "openid profile",
      response_type: "id_token",
    })
    requests.handoffs++
    return route.fulfill({ headers, json: { url: auth } })
  })
  await page.route("**/api/auth/telegram/callback", (route) => {
    expect(route.request().method()).toBe("POST")
    expect(route.request().postDataJSON()).toEqual({ idToken: "signed-token" })
    expect(route.request().headers().origin).toBe(new URL(page.url()).origin)
    requests.callbacks++
    return route.fulfill({ status: 204 })
  })
  return requests
}

for (const [name, platform] of [
  ["Android", "WebView"],
  ["iPhone", "TelegramGameProxy"],
] as const) {
  test(`a Stats link in Telegram for ${name} signs in on the same page`, async ({
    page,
  }) => {
    const requests = await telegramBrowser(page, platform)
    await page.goto("/dashboard?range=7d")
    await expect(page.locator(".telegram-login")).toHaveText("My profile", {
      timeout: 15000,
    })
    await expect(page).toHaveURL(/\/dashboard\?range=7d$/u)
    expect(requests).toEqual({ starts: 1, handoffs: 1, callbacks: 1 })
  })
}

test("cancellation leaves Stats open and an explicit tap retries in Telegram", async ({
  page,
}) => {
  const requests = await telegramBrowser(page, "TelegramGameProxy", true)
  await page.goto("/dashboard/videos?range=7d")
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("cancelled")))
    .toBe("true")
  await page.reload()
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0)
  expect(requests).toEqual({ starts: 1, handoffs: 1, callbacks: 0 })
  await page.locator(".telegram-login").click()
  await expect(page.locator(".telegram-login")).toHaveText("My profile")
  await expect(page).toHaveURL(/\/dashboard\/videos\?range=7d$/u)
  expect(requests).toEqual({ starts: 2, handoffs: 2, callbacks: 1 })
})
