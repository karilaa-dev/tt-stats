vi.mock("@/lib/auth/store", () => import("./auth-store-fixture"))
import { afterEach, describe, expect, it, vi } from "vitest"
import type { APIContext, AstroCookies } from "astro"
import {
  GET as callback,
  POST as inAppCallback,
} from "@/src/pages/api/auth/telegram/callback"
import {
  GET as start,
  POST as inAppStart,
} from "@/src/pages/api/auth/telegram/start"
import { GET as getSession, DELETE as logout } from "@/src/pages/api/session"
import { telegramLoginFailureDetails } from "@/lib/auth/diagnostics"
import {
  createUserSession,
  getUserSession,
  loginTransactions,
  LOGIN_COOKIE,
  USER_COOKIE,
} from "@/lib/auth/session"
const finish = vi.hoisted(() => vi.fn())
const verify = vi.hoisted(() => vi.fn())
const env = vi.hoisted(() => vi.fn())
vi.mock("@/lib/auth/telegram", () => ({
  beginTelegramLogin: async () => ({
    transaction: {
      state: "state",
      nonce: "nonce",
      verifier: "verifier",
      redirectUri: "https://example.test/api/auth/telegram/callback",
    },
    url: new URL("https://oauth.telegram.org/auth"),
  }),
  finishTelegramLogin: finish,
  getOAuthEnv: env,
  verifyInAppLogin: verify,
}))
function context(
  url: string,
  values: Record<string, string> = {},
  method = "GET",
  origin?: string,
  body?: string
) {
  const store = new Map(Object.entries(values))
  const cookies = {
    get: (name: string) =>
      store.has(name) ? { value: store.get(name)! } : undefined,
    set: vi.fn((name: string, value: string) => {
      store.set(name, value)
    }),
    delete: vi.fn((name: string) => {
      store.delete(name)
    }),
  } as unknown as AstroCookies
  return {
    url: new URL(url),
    cookies,
    request: new Request(url, {
      method,
      body,
      headers: origin ? { origin } : {},
    }),
    redirect: (path: string, status: number) =>
      new Response(null, { status, headers: { Location: path } }),
  } as APIContext
}
afterEach(() => {
  finish.mockReset()
  env.mockReset()
  verify.mockReset()
  vi.unstubAllEnvs()
})
describe("OAuth callback and logout", () => {
  it.each([
    ["2026", "/wrapped-2026"],
    ["https://example.org", "/dashboard/me"],
  ])(
    "preserves only the fixed Wrapped destination through login for %s",
    async (value, destination) => {
      const login = context(
        `https://example.test/api/auth/telegram/start?wrapped=${value}`
      )
      const started = await start(login)
      expect(
        new URL(started.headers.get("location")!).searchParams.has("prompt")
      ).toBe(false)
      const token = login.cookies.get(LOGIN_COOKIE)!.value
      finish.mockResolvedValue({ id: "123", name: "Owner", username: null })
      const response = await callback(
        context(
          "https://example.test/api/auth/telegram/callback?state=state&code=code&wrapped=2026",
          { [LOGIN_COOKIE]: token }
        )
      )
      expect(response.headers.get("location")).toBe(destination)
    }
  )
  it("logs only safe diagnostics when Telegram rejects the token exchange", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    await loginTransactions.set(
      "failed-exchange",
      {
        state: "state",
        nonce: "nonce",
        verifier: "verifier",
        redirectUri: "https://example.test/api/auth/telegram/callback",
      },
      600_000
    )
    finish.mockRejectedValue(
      Object.assign(new Error("sentinel-client-secret"), {
        code: "OAUTH_RESPONSE_BODY_ERROR",
        error: "invalid_client",
        error_description: "sentinel-access-token",
        cause: { id_token: "sentinel-id-token" },
      })
    )
    const ctx = context(
      "https://example.test/api/auth/telegram/callback?state=state&code=code",
      { [LOGIN_COOKIE]: "failed-exchange" }
    )
    const response = await callback(ctx)
    expect(response.headers.get("location")).toBe("/dashboard/me?login=failed")
    expect(ctx.cookies.get(USER_COOKIE)).toBeUndefined()
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "[telegram-login] callback failed",
      {
        code: "OAUTH_RESPONSE_BODY_ERROR",
        providerError: "invalid_client",
        claim: "unknown",
        reason: "unknown",
        algorithm: "unknown",
      }
    )
    expect(JSON.stringify(log.mock.calls)).not.toContain("sentinel")
  })
  it("retains failing claim names without exposing claim values or arbitrary errors", () => {
    expect(
      telegramLoginFailureDetails({
        code: "OAUTH_JWT_CLAIM_COMPARISON_FAILED",
        cause: { claim: "nonce", claims: { nonce: "sentinel-nonce" } },
      })
    ).toEqual({
      code: "OAUTH_JWT_CLAIM_COMPARISON_FAILED",
      providerError: "unknown",
      claim: "nonce",
      reason: "unknown",
      algorithm: "unknown",
    })
    for (const error of [
      undefined,
      "sentinel-error",
      {
        code: "sentinel-code",
        error: "sentinel-error",
        cause: { claim: "sentinel-claim" },
      },
    ]) {
      expect(telegramLoginFailureDetails(error)).toEqual({
        code: "unknown",
        providerError: "unknown",
        claim: "unknown",
        reason: "unknown",
        algorithm: "unknown",
      })
    }
  })
  it("bounds cyclic causes and redacts nested messages and header values", () => {
    const error = new Error("sentinel-top-level")
    const cause = {
      message: 'unexpected JWT "alg" header parameter: sentinel-secret',
      header: { alg: "sentinel-secret" },
      claim: "sentinel-secret",
      cause: error,
    }
    error.cause = cause
    expect(telegramLoginFailureDetails(error)).toEqual({
      code: "unknown",
      providerError: "unknown",
      claim: "unknown",
      reason: "unknown",
      algorithm: "unknown",
    })
  })
  it("consumes login transactions once and replaces the previous session", async () => {
    const previous = await createUserSession({
      id: "1",
      name: "Before",
      username: null,
    })
    await loginTransactions.set(
      "route-test",
      {
        state: "state",
        nonce: "nonce",
        verifier: "verifier",
        redirectUri: "https://example.test/api/auth/telegram/callback",
      },
      600_000
    )
    finish.mockResolvedValue({ id: "2", name: "After", username: null })
    const ctx = context(
      "https://example.test/api/auth/telegram/callback?state=state&code=code",
      { [LOGIN_COOKIE]: "route-test", [USER_COOKIE]: previous }
    )
    expect((await callback(ctx)).headers.get("location")).toBe("/dashboard/me")
    const token = ctx.cookies.get(USER_COOKIE)!.value
    expect((await getUserSession(token))?.id).toBe("2")
    expect(await getUserSession(previous)).toBeNull()
    expect(ctx.cookies.set).toHaveBeenCalledWith(
      USER_COOKIE,
      token,
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: 604800,
      })
    )
    const replay = context(ctx.url.href, { [LOGIN_COOKIE]: "route-test" })
    expect((await callback(replay)).headers.get("location")).toContain(
      "login=expired"
    )
    expect(finish).toHaveBeenCalledOnce()
  })
  it.each([
    "state=wrong&code=code",
    "state=state&state=state&code=code",
    "state=state&error=access_denied",
  ])("does not create a session for %s", async (query) => {
    await loginTransactions.set(
      "reject-test",
      {
        state: "state",
        nonce: "nonce",
        verifier: "verifier",
        redirectUri: "https://example.test/api/auth/telegram/callback",
      },
      600_000
    )
    const ctx = context(
      `https://example.test/api/auth/telegram/callback?${query}`,
      { [LOGIN_COOKIE]: "reject-test" }
    )
    expect((await callback(ctx)).status).toBe(303)
    expect(ctx.cookies.get(USER_COOKIE)).toBeUndefined()
    expect(finish).not.toHaveBeenCalled()
    expect(await loginTransactions.take("reject-test")).toBeUndefined()
  })
  it("rejects cross-origin logout and exposes only the current safe profile", async () => {
    const token = await createUserSession({
      id: "123",
      name: "User",
      username: null,
    })
    const values = { [USER_COOKIE]: token }
    const session = await getSession(
      context("https://example.test/api/session", values)
    )
    expect(await session.json()).toEqual({
      user: { id: "123", name: "User", username: null },
      admin: false,
      loginAvailable: false,
    })
    expect(session.headers.get("cache-control")).toBe("no-store")
    expect(
      (
        await logout(
          context(
            "https://example.test/api/session",
            values,
            "DELETE",
            "https://evil.example"
          )
        )
      ).status
    ).toBe(403)
    expect(await getUserSession(token)).not.toBeNull()
    expect(
      (
        await logout(
          context(
            "https://example.test/api/session",
            values,
            "DELETE",
            "https://example.test"
          )
        )
      ).status
    ).toBe(200)
    expect(await getUserSession(token)).toBeNull()
  })
})

describe("Telegram in-app login", () => {
  const site = "https://example.test"
  const loginPath = site + "/api/auth/telegram/"
  const complete = (token: string, origin = site) =>
    context(
      loginPath + "callback",
      { [LOGIN_COOKIE]: token },
      "POST",
      origin,
      JSON.stringify({ idToken: "signed-token", id: "forged" })
    )
  it("binds a signed result to one browser transaction and rotates the session", async () => {
    env.mockReturnValue({ id: "123456", origin: site, secret: "private" })
    const login = context(loginPath + "start", {}, "POST", site)
    const started = await inAppStart(login)
    expect(started.headers.get("cache-control")).toBe("no-store")
    const data = await started.json()
    expect(data).toEqual({
      clientId: "123456",
      nonce: expect.stringMatching(/^[\w-]{43}$/u),
    })
    const token = login.cookies.get(LOGIN_COOKIE)!.value
    expect(
      (await inAppCallback(complete(token, "https://evil.example"))).status
    ).toBe(403)
    expect(verify).not.toHaveBeenCalled()
    const result = complete(token)
    const previous = await createUserSession({
      id: "1",
      name: "Previous",
      username: null,
    })
    result.cookies.set(USER_COOKIE, previous)
    verify.mockResolvedValue({ id: "42", name: "Lee", username: null })
    expect((await inAppCallback(result)).status).toBe(204)
    expect(verify).toHaveBeenCalledWith("signed-token", data.nonce)
    expect(
      (await getUserSession(result.cookies.get(USER_COOKIE)!.value))?.id
    ).toBe("42")
    expect(await getUserSession(previous)).toBeNull()
    expect(result.cookies.get(LOGIN_COOKIE)).toBeUndefined()
    expect((await inAppCallback(complete(token))).status).toBe(401)
    expect(verify).toHaveBeenCalledOnce()
  })

  it("keeps redirect transactions and failed in-app logins from creating sessions", async () => {
    env.mockReturnValue({ id: "123456", origin: site })
    const login = context(loginPath + "start", {}, "POST", site)
    await start(login)
    const wrong = complete(login.cookies.get(LOGIN_COOKIE)!.value)
    expect((await inAppCallback(wrong)).status).toBe(401)
    expect(verify).not.toHaveBeenCalled()
    await inAppStart(login)
    const failed = complete(login.cookies.get(LOGIN_COOKIE)!.value)
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      verify.mockRejectedValue(new Error("sensitive token"))
      expect((await inAppCallback(failed)).status).toBe(401)
      expect(failed.cookies.get(USER_COOKIE)).toBeUndefined()
      expect(JSON.stringify(log.mock.calls)).not.toContain("sensitive token")
    } finally {
      log.mockRestore()
    }
  })
  it("starts only for the configured Stats origin", async () => {
    env.mockReturnValue({ id: "123456", origin: site })
    for (const [host, origin] of [
      [site, "https://evil.example"],
      ["https://evil.example", "https://evil.example"],
    ]) {
      const login = context(
        host + "/api/auth/telegram/start",
        {},
        "POST",
        origin
      )
      expect((await inAppStart(login)).status).toBe(403)
      expect(login.cookies.get(LOGIN_COOKIE)).toBeUndefined()
    }
  })
})
