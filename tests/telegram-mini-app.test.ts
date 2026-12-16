import { createHmac } from "node:crypto"
import { describe, expect, it } from "vitest"
import { verifyMiniAppLogin } from "@/lib/auth/mini-app"

const token = "12345:test_bot"
const profile = {
  id: 9876543210,
  first_name: "Lee &",
  last_name: "Kim +",
  username: "lee_kim",
}
function signed(age = 0, user = JSON.stringify(profile)) {
  const date = String(Math.floor(Date.now() / 1000) - age)
  const secret = createHmac("sha256", "WebAppData").update(token).digest()
  const hash = createHmac("sha256", secret)
    .update(`auth_date=${date}\nquery_id=A+B\nsignature=abc-123\nuser=${user}`)
    .digest("hex")
  return new URLSearchParams({
    user,
    query_id: "A+B",
    hash,
    signature: "abc-123",
    auth_date: date,
  }).toString()
}

describe("Telegram Mini App launch", () => {
  it("checks all signed fields and uses the numeric Telegram ID", () => {
    expect(verifyMiniAppLogin(signed(), token)?.user).toEqual({
      id: "9876543210",
      name: "Lee & Kim +",
      username: "lee_kim",
    })
  })
  it("rejects expired, future, unsigned, ambiguous and altered launches", () => {
    const raw = signed()
    for (const value of [
      signed(601),
      signed(-60),
      signed(0, "{"),
      signed(0, '{"id":0,"first_name":"Foo"}'),
      raw.replace("9876543210", "1"),
      raw.replace("abc-123", "abc"),
      raw.replace("hash=", "no_hash="),
      raw + "&user=x",
      raw + "&hash=x",
    ])
      expect(verifyMiniAppLogin(value, token)).toBeNull()
    expect(verifyMiniAppLogin(raw, "9999:another_bot")).toBeNull()
  })
})
