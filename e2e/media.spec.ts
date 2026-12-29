import { loginAsAdmin } from "./session-fixture"
import { expect, test } from "@playwright/test"

test.beforeEach(async ({ context, baseURL }) => {
  await loginAsAdmin(context, baseURL!)
})

test("history opens media and links cache-hit downloads to other chats", async ({
  page,
}) => {
  await page.goto("/dashboard/users?id=123456789")
  const history = page.getByRole("list", {
    name: "Download history",
    exact: true,
  })
  await expect(history).toBeVisible()
  const rows = history.getByRole("listitem")
  await expect(
    rows.nth(3).getByRole("button", { name: "View media" })
  ).toHaveCount(0)
  await expect(
    rows.nth(4).getByRole("button", { name: "View media" })
  ).toHaveCount(0)
  await page
    .getByRole("switch", { name: "Show only records with media preview" })
    .click()
  // Two audio downloads have a saved sound and offer the audio player.
  await expect(history.getByRole("listitem")).toHaveCount(20)
  await expect(history.getByRole("button", { name: "View media" })).toHaveCount(
    18
  )
  await expect(history.getByRole("button", { name: "Play audio" })).toHaveCount(
    2
  )
  await page.goBack()
  await expect(history.getByRole("listitem")).toHaveCount(20)
  await expect(
    rows.nth(0).getByRole("button", { name: "Other downloaders" })
  ).toHaveCount(1)
  await history.getByRole("button", { name: "View media" }).first().click()
  const media = page.getByRole("dialog", { name: "Saved media" })
  await expect(
    media.getByText("Saved media is unavailable in demo mode.")
  ).toBeVisible()
  await expect(
    media.getByRole("link", { name: "Open original post" })
  ).toHaveAttribute("href", /tiktok/)
  await page.keyboard.press("Escape")
  await history
    .getByRole("button", { name: "Other downloaders" })
    .first()
    .click()
  const others = page.getByRole("dialog", { name: "Other downloaders" })
  await expect(others.getByRole("table")).toBeVisible()
  await others.getByRole("link", { name: "9007199254740993" }).click()
  await expect(page).toHaveURL(/id=9007199254740993/)
  await expect(page.getByText("Download statistics")).toBeVisible()
})

test("top videos show ranked counts and preserve page navigation", async ({
  page,
  isMobile,
}) => {
  await page.goto("/dashboard/videos?range=all")
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0)
  const table = page.getByRole("table", { name: "Most downloaded videos" })
  await expect(table).toBeVisible()
  await expect(table.getByRole("row").nth(1)).toContainText("60")
  const identityHeader = table.getByRole("columnheader", {
    name: "Video ID",
    exact: true,
  })
  if (isMobile) await expect(identityHeader).toHaveCount(1)
  else await expect(identityHeader).toBeVisible()
  await expect(table.getByRole("row").nth(1)).toContainText(
    "7539876543210000001"
  )
  await expect(table).not.toContainText("https://")
  await expect(
    table.getByRole("row").nth(3).getByRole("button", { name: "View media" })
  ).toHaveCount(0)
  const countHeader = table.getByRole("columnheader", {
    name: "People downloaded",
  })
  if (isMobile) await expect(countHeader).toHaveCount(1)
  else await expect(countHeader).toBeVisible()
  await table.getByRole("button", { name: "View media" }).first().click()
  await expect(page.getByRole("dialog", { name: "Saved media" })).toBeVisible()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Go to next page" }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(
    table.getByRole("row").nth(1).getByRole("cell").first()
  ).toHaveText("21")
  await expect(
    page.getByRole("button", { name: "Go to next page" })
  ).toBeDisabled()
  await page.getByRole("button", { name: "Go to previous page" }).click()
  await expect(table).toBeVisible()
  // The first page is the default and is omitted from canonical URLs.
  await expect(page).not.toHaveURL(/page=/)
  await page.goBack()
  await expect(
    table.getByRole("row").nth(1).getByRole("cell").first()
  ).toHaveText("21")
  await page.goto("/dashboard/videos?range=all&page=3")
  await expect(page.getByText("No videos found")).toBeVisible()
})

test("media endpoints reject invalid IDs and pages", async ({
  page,
  baseURL,
}) => {
  for (const downloadId of [
    "abc",
    "0",
    "9223372036854775808",
    "audio:0",
    "audio:abc",
    "music:1",
  ]) {
    const response = await page.request.post("/_actions/getDownloadMedia", {
      data: { downloadId },
      headers: { origin: baseURL! },
    })
    expect(response.status()).toBe(400)
    expect(
      (await page.request.get(`/api/media/${downloadId}/0`)).status()
    ).toBe(400)
  }
  expect(
    (
      await page.request.post("/_actions/getPopularVideos", {
        data: { page: 0 },
        headers: { origin: baseURL! },
      })
    ).status()
  ).toBe(400)
})

test("an unbuilt ranking shows setup instructions without automatic retries", async ({
  page,
}) => {
  let requests = 0
  const routePattern = "**/_actions/getPopularVideos/**"
  await page.route(routePattern, async (route) => {
    requests += 1
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({
        type: "AstroActionError",
        code: "INTERNAL_SERVER_ERROR",
        message:
          "The @ttgrab Stats schema exists, but its initial rolling or daily refresh has not completed. Check the queued refreshes under Operations.",
      }),
    })
  })
  // The first period arrives server-rendered; another period loads in the browser.
  await page.goto("/dashboard/videos")
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0)
  await page.getByRole("button", { name: "All time", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText(
    "Statistics snapshots are not ready"
  )
  await expect(
    page.getByRole("link", { name: "Open Operations" })
  ).toHaveAttribute("href", "/dashboard/jobs")
  await expect(page.getByLabel("Loading top videos")).toHaveCount(0)
  expect(requests).toBe(1)
  await page.unroute(routePattern)
  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await expect(
    page.getByRole("table", { name: "Most downloaded videos" })
  ).toBeVisible()
  await expect(page.getByText(/Rankings update daily/)).toContainText(
    "Last updated"
  )
})
