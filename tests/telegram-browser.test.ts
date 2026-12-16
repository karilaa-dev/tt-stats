// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest"
import { autoLoginWithTelegram } from "@/lib/auth/telegram-browser"

const guest = { user: null, admin: false, loginAvailable: true }

afterEach(() => {
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

it("leaves regular browsers and authenticated Telegram sessions alone", () => {
  autoLoginWithTelegram(guest)
  vi.stubGlobal("TelegramWebviewProxy", { postEvent: vi.fn() })
  autoLoginWithTelegram({
    ...guest,
    user: { id: "42", name: "Lee", username: null },
  })
  autoLoginWithTelegram({ ...guest, loginAvailable: false })
  expect(sessionStorage.length).toBe(0)
})
