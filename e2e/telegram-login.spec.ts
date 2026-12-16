import { expect, test } from "@playwright/test"
import { createHmac, randomUUID } from "node:crypto"
import { seedTestSession } from "./session-fixture"

test("a signed Mini App launch opens My profile and cannot undo logout", async ({
  page,
  baseURL,
}) => {
  // Fake-data mode skips schema setup. Prepare the isolated website tables.
  await seedTestSession()
  const data = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: randomUUID(),
    user: JSON.stringify({
      id: 88776655,
      first_name: "Taylor",
      last_name: "Example",
    }),
  })
  const secret = createHmac("sha256", "WebAppData")
    .update("12345:browser_test_bot")
    .digest()
  const check = Array.from(data, ([k, v]) => `${k}=${v}`).join("\n")
  data.set("hash", createHmac("sha256", secret).update(check).digest("hex"))
  await page.addInitScript(() => {
    const Telegram: { WebView?: { receiveEvent(event: string): void } } = {}
    Object.assign(window, {
      Telegram,
      TelegramWebviewProxy: {
        postEvent(event: string) {
          if (event === "web_app_request_theme")
            Telegram.WebView?.receiveEvent("theme_changed")
        },
      },
    })
  })
  const url =
    "/dashboard/me#tgWebAppData=" +
    encodeURIComponent(data.toString()) +
    "&tgWebAppPlatform=android"
  await page.goto(url)
  await expect(page.getByText("Taylor Example", { exact: true })).toBeVisible({
    timeout: 15000,
  })
  await expect(page).toHaveURL(baseURL + "/dashboard/me")
  await page.reload()
  await expect(page.getByText("Taylor Example", { exact: true })).toBeVisible({
    timeout: 15000,
  })
  await page.getByRole("button", { name: "Log out" }).click()
  await expect(
    page.getByText("See your download history", { exact: true })
  ).toBeVisible()
  const replay = await page.request.post("/api/auth/telegram/mini-app", {
    headers: { origin: baseURL! },
    data: data.toString(),
  })
  expect(replay.status()).toBe(401)
  expect(
    (await (await page.request.get("/api/session")).json()).user
  ).toBeNull()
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
