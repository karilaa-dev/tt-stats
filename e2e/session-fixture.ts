import { test, type BrowserContext } from "@playwright/test"
import { seedTestSession as seedDatabaseSession } from "../scripts/test-session.mjs"

export async function seedTestSession(telegramId?: string) {
  test.skip(
    Boolean(process.env.GITHUB_ACTIONS),
    "Session fixtures require a disposable local PostgreSQL database"
  )
  return seedDatabaseSession(telegramId)
}

export async function loginAsAdmin(context: BrowserContext, baseURL: string) {
  const token = await seedTestSession()
  await context.addCookies([
    {
      name: "tt_stats_user",
      value: token,
      url: baseURL,
      httpOnly: true,
      sameSite: "Lax",
    },
  ])
}
