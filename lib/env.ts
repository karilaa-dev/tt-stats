import "@/lib/server-only"

import { z } from "zod"

const postgresUrl = z
  .string()
  .min(1)
  .superRefine((value, context) => {
    try {
      const url = new URL(value)
      if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
        context.addIssue({ code: "custom", message: "must use PostgreSQL" })
      }
    } catch {
      context.addIssue({ code: "custom", message: "must be a valid URL" })
    }
  })

const dbEnvSchema = z.object({
  DB_URL: postgresUrl,
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(50).default(5),
})

const telegramEnvSchema = z.object({
  BOT_TOKEN: z.string().trim().min(1),
  TELEGRAM_API_ID: z.coerce.number().int().positive(),
  TELEGRAM_API_HASH: z.string().regex(/^[a-fA-F0-9]{32}$/u),
})

const optionalHttpUrl = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z
    .string()
    .url()
    .refine((value) => {
      const url = new URL(value)
      return (
        ["http:", "https:"].includes(url.protocol) &&
        url.username === "" &&
        url.password === ""
      )
    })
    .optional()
)

const videoMonitorEnvSchema = z
  .object({
    VIDEO_INACTIVITY_WEBHOOK_URL: optionalHttpUrl,
    VIDEO_INACTIVITY_NTFY_URL: optionalHttpUrl,
    VIDEO_INACTIVITY_NTFY_TOKEN: z.preprocess(
      (value) =>
        typeof value === "string" && value.trim() === "" ? undefined : value,
      z.string().min(1).optional()
    ),
  })
  .superRefine((value, context) => {
    if (value.VIDEO_INACTIVITY_WEBHOOK_URL && value.VIDEO_INACTIVITY_NTFY_URL) {
      context.addIssue({
        code: "custom",
        message: "configure either a webhook or ntfy, not both",
      })
    }
    if (value.VIDEO_INACTIVITY_NTFY_TOKEN && !value.VIDEO_INACTIVITY_NTFY_URL) {
      context.addIssue({
        code: "custom",
        message: "an ntfy token requires an ntfy topic URL",
      })
    }
  })

export type DbEnv = z.output<typeof dbEnvSchema>
export type TelegramEnv = z.output<typeof telegramEnvSchema>
export type VideoMonitorEnv =
  | { provider: "webhook"; url: string }
  | { provider: "ntfy"; url: string; token?: string }

export function getDbEnv(source: NodeJS.ProcessEnv = process.env): DbEnv {
  return dbEnvSchema.parse(source)
}

/** Only Bot API calls use this server. MTProto and OAuth have separate endpoints. */
export function getTelegramApiBaseUrl(
  source: NodeJS.ProcessEnv = process.env
): string {
  const value = source.TELEGRAM_API_BASE_URL?.trim()
  if (!value) return "https://api.telegram.org"
  if (/[?#]/u.test(value) || !optionalHttpUrl.safeParse(value).success)
    throw new Error("Invalid TELEGRAM_API_BASE_URL")
  return value.replace(/\/+$/u, "")
}

export function getTelegramEnv(
  source: NodeJS.ProcessEnv = process.env
): TelegramEnv | null {
  if (!source.TELEGRAM_API_ID?.trim() && !source.TELEGRAM_API_HASH?.trim())
    return null
  return telegramEnvSchema.parse(source)
}

export function getVideoMonitorEnv(
  source: NodeJS.ProcessEnv = process.env
): VideoMonitorEnv | null {
  const parsed = videoMonitorEnvSchema.parse(source)
  if (parsed.VIDEO_INACTIVITY_WEBHOOK_URL) {
    return { provider: "webhook", url: parsed.VIDEO_INACTIVITY_WEBHOOK_URL }
  }
  if (parsed.VIDEO_INACTIVITY_NTFY_URL) {
    return {
      provider: "ntfy",
      url: parsed.VIDEO_INACTIVITY_NTFY_URL,
      token: parsed.VIDEO_INACTIVITY_NTFY_TOKEN,
    }
  }
  return null
}

export function validateRuntimeConfiguration(
  source: NodeJS.ProcessEnv = process.env
): void {
  getDbEnv(source)
  getAdminTelegramId(source)
}

export function getAdminTelegramId(
  source: NodeJS.ProcessEnv = process.env
): string | null {
  const id = source.ADMIN_TELEGRAM_ID?.trim()
  if (!id) return null
  if (!/^[1-9]\d{0,15}$/u.test(id) || !Number.isSafeInteger(Number(id))) {
    throw new Error(
      "ADMIN_TELEGRAM_ID must be a positive numeric Telegram user ID"
    )
  }
  return id
}

/** tt-scrap owns these tables in DB_URL; never migrate them from tt-stats. */
export function getScraperSchema(
  source: NodeJS.ProcessEnv = process.env
): string {
  return z
    .string()
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/u)
    .parse(source.SCRAP_DB_SCHEMA?.trim() || "public")
}

export function getInstagramMonitorEnv(
  source: NodeJS.ProcessEnv = process.env
): Extract<VideoMonitorEnv, { provider: "ntfy" }> | null {
  const dedicated = Boolean(source.INSTAGRAM_DEAD_NTFY_URL?.trim())
  const env = getVideoMonitorEnv({
    VIDEO_INACTIVITY_NTFY_URL: dedicated
      ? source.INSTAGRAM_DEAD_NTFY_URL
      : source.VIDEO_INACTIVITY_NTFY_URL,
    VIDEO_INACTIVITY_NTFY_TOKEN: dedicated
      ? source.INSTAGRAM_DEAD_NTFY_TOKEN
      : source.VIDEO_INACTIVITY_NTFY_TOKEN,
  })
  if (!dedicated && source.INSTAGRAM_DEAD_NTFY_TOKEN?.trim())
    throw new Error("An Instagram ntfy token requires its own topic URL")
  return env?.provider === "ntfy" ? env : null
}
