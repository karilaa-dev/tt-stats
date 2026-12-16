import { expect, test } from "@playwright/test"

test("a normal Stats link in Telegram returns signed in on the same page", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, { TelegramWebviewProxy: { postEvent() {} } })
  })
  let signedIn = false
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: {
        user: signedIn ? { id: "42", name: "Lee", username: null } : null,
        admin: false,
        loginAvailable: true,
      },
    })
  )
  await page.route("**/api/auth/telegram/start**", (route) => {
    signedIn = true
    return route.fulfill({
      status: 303,
      headers: {
        location: new URL(route.request().url()).searchParams.get("returnTo")!,
      },
    })
  })
  await page.goto("/dashboard?range=7d")
  await expect(page.locator(".telegram-login")).toHaveText("My profile", {
    timeout: 15000,
  })
  await expect(page).toHaveURL(/\/dashboard\?range=7d$/u)
})

test("Telegram browser starts OAuth once and respects cancellation", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 Telegram-Android/12.0",
    })
  })
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: { user: null, admin: false, loginAvailable: true },
    })
  )
  const starts: string[] = []
  await page.route("**/api/auth/telegram/start**", (route) => {
    starts.push(new URL(route.request().url()).searchParams.get("returnTo")!)
    return route.fulfill({
      status: 303,
      headers: { location: "/dashboard/videos?range=7d" },
    })
  })
  const returned = page.waitForResponse(
    (response) => starts.length === 1 && response.url().endsWith("/api/session")
  )
  await page.goto("/dashboard/videos?range=7d")
  await returned
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0)
  await expect(page).toHaveURL(/\/dashboard\/videos\?range=7d$/u)
  expect(starts).toEqual(["/dashboard/videos?range=7d"])
})
