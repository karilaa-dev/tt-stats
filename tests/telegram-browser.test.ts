// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest"
import { autoLoginWithTelegram } from "@/lib/auth/telegram-browser"

const guest = { user: null, admin: false, loginAvailable: true }

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  sessionStorage.clear()
  history.replaceState(null, "", "/")
})

it("ignores a pasted launch link in the ordinary Telegram browser", async () => {
  vi.useFakeTimers()
  const post = vi.fn()
  vi.stubGlobal("fetch", post)
  vi.stubGlobal("TelegramWebviewProxy", { postEvent: vi.fn() })
  history.replaceState(null, "", "/dashboard/me#tgWebAppData=pasted")
  const result = autoLoginWithTelegram({ ...guest, loginAvailable: false })
  await vi.advanceTimersByTimeAsync(2000)
  expect(await result).toBe(false)
  expect(location.hash).toBe("")
  expect(post).not.toHaveBeenCalled()
})

it("leaves a regular browser and an existing Telegram browser session alone", async () => {
  const post = vi.fn()
  vi.stubGlobal("fetch", post)
  expect(await autoLoginWithTelegram(guest)).toBe(false)
  vi.stubGlobal("TelegramWebviewProxy", { postEvent: vi.fn() })
  expect(
    await autoLoginWithTelegram({
      ...guest,
      user: { id: "42", name: "Lee", username: null },
    })
  ).toBe(false)
  expect(sessionStorage.length).toBe(0)
  expect(post).not.toHaveBeenCalled()
})
