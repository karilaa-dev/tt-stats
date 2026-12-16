import { readFile } from "node:fs/promises"
import { expect, test, type BrowserContext } from "@playwright/test"
import { parse, stringify } from "devalue"
import type { WrappedSnapshot } from "../lib/stats/types"
import { seedTestSession } from "./session-fixture"

async function signIn(context: BrowserContext, url: string, id: string) {
  await context.addCookies([
    {
      name: "tt_stats_user",
      value: await seedTestSession(id),
      url,
      httpOnly: true,
    },
  ])
}

test("the profile invites the owner, then loads and replays their Wrapped on demand", async ({
  page,
  context,
  baseURL,
}, info) => {
  const requests: unknown[] = []
  page.on("request", (request) => {
    if (request.url().includes("_actions/getMyWrapped"))
      requests.push(request.postDataJSON())
  })
  await page.goto("/dashboard/me")
  const invite = page.getByRole("button", { name: "View my Wrapped" })
  await expect(invite).toHaveCount(0)
  await signIn(context, baseURL!, "9007199254740993")
  await page.reload()
  await expect(invite).toBeInViewport()
  await expect(
    page.getByRole("heading", { name: "@ttgrab Wrapped 2026" })
  ).toBeVisible()
  await expect(invite).toBeEnabled()
  await page.screenshot({ path: info.outputPath("invite.png") })
  expect(requests).toEqual([])
  await invite.click()
  const dialog = page.getByRole("dialog", { name: "@ttgrab Wrapped 2026" })
  const active = dialog.locator('[data-active="true"]')
  await expect(active).toContainText("27")
  await expect(active).toContainText("Alex Example")
  expect(requests).toEqual([{}])
  await page.screenshot({
    path: info.outputPath("story.png"),
    animations: "disabled",
  })
  await page.keyboard.press("ArrowRight")
  await expect(active).toContainText("Videos stole the show")
  await expect(active).toContainText("Videos19")
  await expect(active).toContainText("Images5")
  await expect(active).not.toContainText("Albums")
  await page.keyboard.press("ArrowLeft")
  await expect(active).toContainText("27")
  for (const text of [
    "Videos stole the show",
    "Your busiest day",
    "Your longest streak",
    "@demo",
    "Sent in chats",
    "Great minds scroll alike",
    "6 other people downloaded this",
    "Your early finds",
  ]) {
    await dialog.getByRole("button", { name: "Next", exact: true }).click()
    await expect(active).toContainText(text)
    if (text === "Sent in chats") {
      await expect(active.locator("strong")).toHaveText("8")
      await expect(active).toContainText("videos you sent with @ttgrab.")
      await expect(active).toContainText("Different videos · 6")
    }
    if (text === "Great minds scroll alike")
      await expect(active.locator("strong")).toHaveText("12")
  }
  await expect(active).toContainText("5 other people downloaded this after you")
  const first = active.getByRole("region", { name: "First on @ttgrab" })
  await expect(first).toContainText("Your head start · 42 min")
  await expect(first).toContainText("4 other people downloaded this")
  await expect(first.getByRole("link")).toHaveAttribute(
    "href",
    "https://www.tiktok.com/@demo/video/7539876543210000005"
  )
  await page.screenshot({
    path: info.outputPath("first.png"),
    animations: "disabled",
  })
  await dialog.getByRole("button", { name: "Next", exact: true }).click()
  await expect(dialog.getByRole("img")).toBeInViewport()
  await expect(dialog.getByRole("img")).toContainText("@ttgrab Wrapped")
  await expect(dialog.getByRole("img")).not.toContainText("@demo")
  await expect(dialog.getByRole("img")).not.toContainText("Alex Example")
  await expect(dialog.getByRole("img")).toHaveAccessibleName(
    "@ttgrab Wrapped 2026, Downloads 27, Videos 19, Images 5, Audio 3, Active days 6, Longest streak 6 days, Busiest day Aug 6 · 6 saves, Top platform TikTok, Sent in chats 8, Videos in common 12"
  )
  await dialog.getByRole("button", { name: "Save card" }).focus()
  await page.keyboard.press("ArrowLeft")
  await expect(
    dialog.getByRole("button", { name: "Next", exact: true })
  ).toBeFocused()
  await expect(dialog.getByRole("img")).toHaveCount(0)
  await page.keyboard.press("ArrowRight")
  const download = page.waitForEvent("download")
  await dialog.getByRole("button", { name: "Save card" }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe("@ttgrab-wrapped-2026.png")
  await file.saveAs(info.outputPath("poster.png"))
  const bytes = await readFile(info.outputPath("poster.png"))
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1152, 1830])
  await dialog.getByRole("button", { name: "Replay" }).click()
  await expect(active).toContainText("27")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(invite).toBeFocused()
  await page.getByRole("button", { name: "Minimize invitation" }).click()
  await page.reload()
  await page.getByRole("button", { name: "@ttgrab Wrapped 2026" }).click()
  await expect(active).toContainText("27")
  await dialog.getByRole("button", { name: "Close", exact: true }).click()
  await expect(dialog).toBeHidden()
})

test("link previews work before login without JavaScript or account data", async ({
  request,
  baseURL,
}) => {
  const redirect = await request.get("/wrapped?userId=999", { maxRedirects: 0 })
  expect(redirect.status()).toBe(302)
  expect(redirect.headers().location).toBe("/wrapped-2026")
  expect(redirect.headers()["cache-control"]).toContain("no-store")
  const response = await request.get("/wrapped")
  expect(response.status()).toBe(200)
  expect(response.url()).toBe(baseURL + "/wrapped-2026")
  const origin = new URL(process.env.APP_ORIGIN ?? "https://stats.ttgrab.app")
    .origin
  for (const page of [redirect, response]) {
    const head = (await page.text()).split("</head>")[0]!
    expect(head).toContain('property="og:title" content="@ttgrab Wrapped 2026"')
    expect(head).toContain('property="og:description" content="Which videos')
    expect(head).toContain(`property="og:url" content="${origin}/wrapped-2026"`)
    expect(head).toContain(
      `property="og:image" content="${origin}/wrapped-2026.png"`
    )
    expect(head).toContain('name="twitter:card" content="summary_large_image"')
    expect(head).not.toContain("userId=999")
  }
  const banner = await request.get(new URL("/wrapped-2026.png", baseURL).href)
  expect(banner.headers()["content-type"]).toContain("image/png")
  const png = await banner.body()
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
})

test("distinct videos open cached playback on demand or link straight to a desktop post", async ({
  page,
  context,
  baseURL,
}, info) => {
  await signIn(context, baseURL!, "123456789")
  const requests: string[] = []
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith("/api/media/")) requests.push(path)
  })
  await page.route(/\/api\/media\/999[46]$/u, (route) =>
    route.fulfill({
      json: {
        unavailableReason: null,
        items: [
          {
            position: 0,
            mediaType: "video",
            url: new URL(route.request().url()).pathname + "/0",
          },
        ],
      },
    })
  )
  await page.route(/\/api\/media\/999[46]\/0$/u, (route) =>
    route.fulfill({ path: "e2e/fixtures/sound.mp4", contentType: "video/mp4" })
  )
  await page.goto("/wrapped-2026")
  const story = page.getByRole("dialog", { name: "@ttgrab Wrapped 2026" })
  const active = story.locator('[data-active="true"]')
  await expect(active).toContainText("Alex Example")
  expect(requests).toEqual([])
  await story.getByRole("button", { name: /Your most popular find/ }).click()
  const watch = active.getByRole("button", { name: "Watch here" })
  await expect(watch).toBeVisible()
  expect(requests).toEqual(["/api/media/9994"])
  await page.screenshot({
    path: info.outputPath("popular.png"),
    animations: "disabled",
  })
  await watch.click()
  const player = page.getByRole("dialog", { name: "Saved media" })
  const video = player.locator("video")
  await expect(player.getByRole("link")).toHaveAttribute(
    "href",
    "https://www.tiktok.com/@demo/video/7539876543210000007"
  )
  await video.evaluate((el: HTMLVideoElement) => el.play())
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth))
    .toBeGreaterThan(0)
  await page.keyboard.press("Escape")
  await expect(player).toHaveCount(0)
  await expect(watch).toBeFocused()
  await page.keyboard.press("ArrowRight")
  await expect(active).toContainText("Your early finds")
  await expect(active.getByRole("link")).toHaveCount(2)
  await expect(
    active.getByRole("region", { name: "Personal record" }).getByRole("link")
  ).toHaveAttribute(
    "href",
    "https://www.tiktok.com/@demo/video/7539876543210000006"
  )
  await expect.poll(() => requests.includes("/api/media/9995")).toBe(true)
  await expect(
    active.getByRole("region", { name: "Personal record" }).getByRole("button")
  ).toHaveCount(0)
  await active
    .getByRole("region", { name: "First on @ttgrab" })
    .getByRole("button", { name: "Watch here" })
    .click()
  await expect(video).toHaveAttribute("src", "/api/media/9996/0")
  await expect(player.getByRole("link")).toHaveAttribute(
    "href",
    "https://www.tiktok.com/@demo/video/7539876543210000005"
  )
  await page.keyboard.press("Escape")
  await expect(watch).toBeFocused()
})

test("the shared URL opens the viewer’s own recap and copies a clean link", async ({
  page,
  context,
  baseURL,
}, info) => {
  const requests: unknown[] = []
  page.on("request", (request) => {
    if (request.url().includes("_actions/getMyWrapped"))
      requests.push(request.postDataJSON())
  })
  const response = await page.goto("/wrapped-2026?userId=999")
  expect(response?.headers()["cache-control"]).toContain("no-store")
  const dialog = page.getByRole("dialog", { name: "@ttgrab Wrapped 2026" })
  await expect(
    dialog.getByRole("link", { name: "Log in with Telegram" })
  ).toHaveAttribute("href", "/api/auth/telegram/start?wrapped=2026")
  await page.screenshot({
    path: info.outputPath("login.png"),
    animations: "disabled",
  })
  expect(requests).toEqual([])
  await signIn(context, baseURL!, "123456789")
  await page.reload()
  await expect(dialog.locator('[data-active="true"]')).toContainText(
    "Alex Example"
  )
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /^Which videos/u
  )
  expect(requests).toEqual([{}])
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await dialog.getByRole("button", { name: "Copy Wrapped link" }).click()
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(baseURL + "/wrapped-2026")
  await dialog.getByRole("button", { name: "Close", exact: true }).click()
  await expect(page).toHaveURL("/dashboard/me")
})

test("a new user can retry a failed request and close an empty recap", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, baseURL!, "456")
  await page.route("**/_actions/getMyWrapped**", (route) => route.abort(), {
    times: 1,
  })
  await page.goto("/dashboard/me")
  await page.getByRole("button", { name: "View my Wrapped" }).click()
  const dialog = page.getByRole("dialog", { name: "@ttgrab Wrapped 2026" })
  await dialog.getByRole("button", { name: "Try again" }).click()
  await expect(dialog).toContainText("No downloads in 2026.")
  await dialog.getByRole("button", { name: "Close", exact: true }).click()
  await expect(dialog).toBeHidden()
})

test("legacy and short recaps omit unavailable statistics", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, baseURL!, "123456789")
  await page.route("**/_actions/getMyWrapped**", async (route) => {
    const response = await route.fetch()
    const recap: WrappedSnapshot = parse(await response.text())
    const { data } = recap
    delete data.inline
    data.tiktok = data.instagram = 12
    data.sharedVideos = 0
    data.videoHighlights = []
    data.creator = null
    recap.season.complete = true
    await route.fulfill({ response, body: stringify(recap) })
  })
  await page.goto("/wrapped-2026")
  const dialog = page.getByRole("dialog", { name: "@ttgrab Wrapped 2026" })
  const markers = dialog.getByRole("navigation").getByRole("button")
  await expect(markers).toHaveCount(5)
  await expect(
    dialog.getByRole("heading", { name: "27 Total downloads" })
  ).toBeVisible()
  await markers.last().click()
  const card = dialog.getByRole("img")
  await expect(card).toHaveAccessibleName(/Busiest day Aug 6 · 6 saves$/u)
  await expect(card).not.toContainText(/Sent in chats|in common|Top platform/u)
})

test("inline sends remain visible when a distinct count is unavailable", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, baseURL!, "123456789")
  await page.route("**/_actions/getMyWrapped**", async (route) => {
    const response = await route.fetch()
    const recap: WrappedSnapshot = parse(await response.text())
    recap.data.inline = { sends: 2, videos: null }
    recap.data.videoHighlights.splice(1, 1)
    await route.fulfill({ response, body: stringify(recap) })
  })
  await page.goto("/wrapped-2026")
  const dialog = page.getByRole("dialog", { name: "@ttgrab Wrapped 2026" })
  await dialog.getByRole("button", { name: /Sent in chats/u }).click()
  const active = dialog.locator('[data-active="true"]')
  await expect(active.locator("strong")).toHaveText("2")
  await expect(active).not.toContainText(/Different videos|every time/u)
  await dialog.getByRole("button", { name: /First on @ttgrab/u }).click()
  await expect(active).toContainText("Your head start · 42 min")
  await expect(active.getByRole("link")).toHaveCount(1)
})

for (const [locale, open, watch, save] of [
  ["en", "View my Wrapped", "Watch here", "Save card"],
  ["ru", "Смотреть мой Wrapped", "Смотреть здесь", "Сохранить"],
  ["uk", "Переглянути мій Wrapped", "Дивитися тут", "Зберегти"],
] as const)
  test(`the ${locale} story fits a small screen with reduced motion`, async ({
    page,
    context,
    baseURL,
  }, info) => {
    await signIn(context, baseURL!, "123456789")
    await context.addCookies([
      { name: "tt_stats_locale", value: locale, url: baseURL! },
    ])
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.route("**/api/media/*", (route) =>
      route.fulfill({
        json: {
          unavailableReason: null,
          items: [{ position: 0, mediaType: "video", url: "/sample.mp4" }],
        },
      })
    )
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto("/dashboard/me")
    await page.getByRole("button", { name: open }).click()
    const dialog = page.getByRole("dialog", { name: "@ttgrab Wrapped 2026" })
    const markers = dialog.getByRole("navigation").getByRole("button")
    await expect(markers).toHaveCount(10)
    for (const i of [0, 3, 2, 1, 4, 5, 6, 7, 8, 9]) {
      await markers.nth(i).click()
      await expect(markers.nth(i)).toHaveAttribute("aria-current", "step")
      const active = dialog.locator('[data-active="true"]')
      if (i === 8)
        await expect(active.getByRole("button", { name: watch })).toHaveCount(2)
      await expect(active).toBeInViewport({ ratio: 0.99 })
      expect(
        await active.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.scrollHeight <= el.clientHeight
        )
      ).toBe(true)
      expect(
        await active.evaluate(
          (el) => el.getAnimations({ subtree: true }).length
        )
      ).toBe(0)
      await page.screenshot({
        path: info.outputPath(`${locale}-${i}.png`),
        scale: "css",
      })
    }
    await expect(dialog.getByRole("button", { name: save })).toBeVisible()
  })
