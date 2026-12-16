import "@/lib/server-only"
import { createHmac, timingSafeEqual } from "node:crypto"
import { telegramUserFromClaims } from "./telegram"
import { LOGIN_SECONDS } from "./session"

// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export function verifyMiniAppLogin(raw: string, token: string) {
  const fields = new URLSearchParams(raw)
  const hash = fields.get("hash")
  if (!hash || !/^[a-f0-9]{64}$/u.test(hash)) return null
  const keys = new Set<string>()
  for (const [key, value] of fields) {
    if (keys.has(key) || !/^[a-z0-9_]+$/u.test(key) || /[\r\n]/u.test(value))
      return null
    keys.add(key)
  }
  fields.delete("hash")
  fields.sort()
  const check = Array.from(fields, ([key, value]) => `${key}=${value}`).join(
    "\n"
  )
  const secret = createHmac("sha256", "WebAppData").update(token).digest()
  const expected = createHmac("sha256", secret).update(check).digest()
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null

  const date = fields.get("auth_date")
  if (!date || !/^\d+$/u.test(date)) return null
  const age = Math.floor(Date.now() / 1000) - Number(date)
  if (age < -30 || age >= LOGIN_SECONDS) return null
  try {
    const profile = JSON.parse(fields.get("user") ?? "")
    if (
      typeof profile?.id !== "number" ||
      typeof profile.first_name !== "string"
    )
      return null
    const user = telegramUserFromClaims({
      id: profile.id,
      name: [profile.first_name, profile.last_name].filter(Boolean).join(" "),
      preferred_username: profile.username,
    })
    return { user, hash, ttl: LOGIN_SECONDS - age }
  } catch {
    return null
  }
}
