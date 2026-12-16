// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest"
import {
  autoLoginWithTelegram,
  loginInTelegram,
  suppressTelegramLogin,
} from "@/lib/auth/telegram-browser"

const guest = { user: null, admin: false, loginAvailable: true }

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

it("leaves regular browsers and authenticated Telegram sessions alone", async () => {
  await autoLoginWithTelegram(guest)
  const postEvent = vi.fn()
  vi.stubGlobal("TelegramWebviewProxy", { postEvent })
  await autoLoginWithTelegram({
    ...guest,
    user: { id: "42", name: "Lee", username: null },
  })
  await autoLoginWithTelegram({ ...guest, loginAvailable: false })
  expect(sessionStorage.length).toBe(0)
  suppressTelegramLogin()
  await autoLoginWithTelegram(guest)
  expect(postEvent).not.toHaveBeenCalled()
})

it("deduplicates requests and restores handlers if the client lacks in-app login", async () => {
  vi.useFakeTimers()
  const previous = vi.fn()
  const telegram = { WebView: { receiveEvent: previous } }
  const postEvent = vi.fn()
  vi.stubGlobal("Telegram", telegram)
  vi.stubGlobal("TelegramWebviewProxy", { postEvent })
  const first = loginInTelegram()
  expect(loginInTelegram()).toBe(first)
  expect(postEvent).toHaveBeenCalledExactlyOnceWith("oauth_request", "{}")
  await vi.advanceTimersByTimeAsync(1600)
  expect(await first).toBe("unsupported")
  expect(telegram.WebView.receiveEvent).toBe(previous)
})

it("never forwards an error or unrelated link to Telegram", async () => {
  const telegram = { WebView: { receiveEvent: vi.fn() } }
  const postEvent = vi.fn(() =>
    telegram.WebView.receiveEvent("oauth_supported")
  )
  vi.stubGlobal("Telegram", telegram)
  vi.stubGlobal("TelegramWebviewProxy", { postEvent })
  const start = () => Response.json({ clientId: "123", nonce: "nonce" })
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(start())
      .mockResolvedValueOnce(Response.json({ error: "Bot domain invalid" }))
      .mockResolvedValueOnce(start())
      .mockResolvedValueOnce(
        Response.json({ url: "tg://resolve?domain=another&startapp=bad" })
      )
  )
  await autoLoginWithTelegram(guest)
  await expect(loginInTelegram()).rejects.toThrow()
  expect(postEvent.mock.calls).toEqual([
    ["oauth_request", "{}"],
    ["oauth_request", "{}"],
  ])
})
